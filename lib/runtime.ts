import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { and, eq, isNull } from "drizzle-orm";
import { audioExten, audioUuid, callIdFromUuid } from "./audio-id";
import { AmiClient, type AmiFrame } from "./ami";
import { asteriskConfigRoot, renderRecordingNotice, writeAsteriskGenerated } from "./asterisk-files";
import { AuditLog, type AuditActor } from "./audit";
import { GatewayHealthBook, laterTimestamp } from "./gateway-health";
import {
  DEFAULT_GATEWAY_TLS_HOST,
  GatewayPhoneBook,
  GatewayPhoneError,
  gatewaySipCandidates,
  gatewaySipHost,
  gatewaySipPort,
  parseGatewayContacts,
  renderGatewayOutboundSlots,
  renderGatewayPhones,
  sqliteClient,
} from "./gateway-phones";
import { hangupCallAudio, startCallAudio, stopCallAudio } from "./call-audio-server";
import { hashPassword, newSessionId, readSession, signSession, sipPassword, verifyPassword } from "./auth";
import { SIGNED_OUT_ELSEWHERE } from "./session-message";
import { initialBoard, reduceBoard, toHuntChannels, type BoardChannel } from "./board";
import { findCustomerByCaller } from "./customers";
import { getDb, type AppDb } from "./db";
import { gatewayConfig, loadLocalEnv } from "./env";
import { issuePassword } from "./line-users";
import { normalizeCallInstant } from "./call-instant";
import { infinixRegistered } from "./infinix-registration";
import { lineSignalFromDialStatus, mergeLineSignal, type LineSignal, type LineSignalState } from "./line-signal";
import { inboundCallerDigits, parseNumber } from "./numbers";
import { originateFields, planOutbound, simulateExtension, type TrunkMode } from "./outbound";
import {
  asteriskHasChannel,
  everyInfinixOutboundChannel,
  isHandsetEndpoint,
  listedHasLineChannel,
  hangupChannelsForCall,
  matchingLineChannels,
  matchOpenCallChannels,
} from "./runtime-channel";
import { businessTimeZone } from "./business-timezone";
import { inferCallStatusFromLegacy, resolveFinishedCall } from "./call-status";
import { isCallOutcome } from "./outcome";
import {
  agentRecordingsAllowed,
  asteriskIdsFromPasswd,
  diskUsageBytes,
  formatBytes,
  getRecordingRow,
  logRecordingAccess,
  partitionFreeBytes,
  recordingDir,
  recordingDisclaimerEnabled,
  recordingDiskWarning,
  recordingFileForCall,
  recordingLookupPaths,
  recordingNoticePresent,
  recordingNoticeWarning,
  recordingWriteWarning,
  mixMonitorAction,
  pickRecordingFile,
  retentionDays,
  setSetting,
} from "./recordings";
import { DeskActivityStore, type DeskLiveRow } from "./desk-activity-store";
import type { DeskTimerSnapshot } from "./desk-activity";
import { deskReportToCsv, type DeskReportPayload } from "./desk-report";
import { buildCallReport, reportToCsv } from "./reports";
import { resolveReportRange, type ReportRangeKey } from "./report-ranges";
import { verifiedTalkSeconds } from "./talk-time";
import { summarizeCalls } from "./stats";
import {
  callOutcomeHistory,
  callRecordings,
  calls,
  customers,
  settings,
  sims,
  users,
  type CallRow,
  type UserRow,
} from "./schema";

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

const DISPOSITIONS = new Set(["answered", "no_answer", "callback", "order_confirmed"]);

/** Bump this when the in-memory Runtime shape changes. getRuntime() keeps the process singleton only while it matches. */
export const RUNTIME_VERSION = 14;

export interface PublicUser {
  id: number;
  username: string;
  displayName: string;
  role: string;
  simSlot: number | null;
  simNumber: string;
}

type Listener = (payload: unknown) => void;

export type LiveStream = {
  userId: number;
  sessionId: string;
  push: (payload: unknown) => void;
  end: () => void;
};

export type AuthResult =
  | { user: UserRow; sessionId: string }
  | { user: null; reason: "missing" | "invalid" | "replaced" };

export class Runtime {
  readonly version: number = RUNTIME_VERSION;
  readonly db: AppDb;
  board: BoardChannel[];
  listeners = new Set<Listener>();
  private liveStreams = new Set<LiveStream>();
  ami: AmiClient | null = null;
  amiState: "down" | "up" = "down";
  issuedPasswords = new Map<number, string>();
  private shopPhoneRegistered: boolean | null = null;
  private lineSignals = new Map<number, LineSignal>();
  private recordingFiles = new Map<number, string>();
  private shopPhoneCheckedAt = 0;

  constructor(db?: AppDb) {
    loadLocalEnv();
    this.db = db ?? getDb();
    this.seed();
    this.board = this.loadBoard();
    void this.reconcileOpenCalls();
    void this.pruneRecordings();
    this.connectAmi();
    if (process.env.AGENT_LINE_DISABLE_AUDIO !== "1") {
      try {
        startCallAudio((token, callUuid) => this.canHear(token, callUuid));
      } catch (error) {
        console.error("call audio", error instanceof Error ? error.message : error);
      }
    }
  }

  seed(): void {
    const existing = this.db.select().from(users).all();
    if (existing.length === 0) {
      const adminPassword = process.env.ADMIN_PASSWORD;
      if (adminPassword) {
        this.insertUser({
          username: process.env.ADMIN_USERNAME || "admin",
          displayName: "Admin",
          password: adminPassword,
          role: "admin",
        });
      }
    }
    if (this.db.select().from(sims).all().length === 0) {
      for (let slot = 1; slot <= 10; slot += 1) {
        this.db
          .insert(sims)
          .values({
            slot,
            e164: "",
            dialPrefix: "",
            isPrimary: slot === 1,
          })
          .run();
      }
    }
    const mode = this.db.select().from(settings).where(eq(settings.key, "trunk_mode")).get();
    if (!mode) {
      const gateway = gatewayConfig();
      const defaultMode = gateway.host && gateway.username && gateway.password
        ? "gateway"
        : process.env.INFINIX_SIP_PASSWORD
          ? "infinix"
          : "gateway";
      this.db.insert(settings).values({ key: "trunk_mode", value: defaultMode }).run();
    }
    this.syncAsteriskFiles();
  }

  snapshot() {
    const trunkMode = this.trunkMode();
    return {
      channels: this.board,
      ami: this.amiState,
      trunkMode,
      shopPhoneRegistered: trunkMode === "infinix" ? this.readShopPhoneRegistered() : null,
      gatewayPhoneSlots: this.gatewayPhones().activeSlots(),
      phoneSlots: this.gatewayPhones().knownSlots(),
      lineSignals: [...this.lineSignals.values()],
      now: new Date().toISOString(),
    };
  }

  private readShopPhoneRegistered(): boolean | null {
    const now = Date.now();
    if (this.shopPhoneCheckedAt === 0 || now - this.shopPhoneCheckedAt > 12_000) {
      this.shopPhoneCheckedAt = now;
      void asteriskText("pjsip show contacts").then((listing) => {
        const next = listing ? infinixRegistered(listing) : null;
        if (next === this.shopPhoneRegistered) return;
        this.shopPhoneRegistered = next;
        this.publish();
      });
    }
    return this.shopPhoneRegistered;
  }

  publish(): void {
    const payload = this.snapshot();
    for (const listener of this.listeners) listener(payload);
  }

  /** Desk users only receive their assigned line. Admins receive the full board. */
  scopedSnapshot(user: UserRow) {
    const snap = this.snapshot();
    if (user.role === "admin") return snap;
    const slot = user.simSlot ?? null;
    const channels = slot == null ? [] : snap.channels.filter((channel) => channel.slot === slot);
    const callIds = new Set(channels.flatMap((channel) => (channel.callId ? [channel.callId] : [])));
    return {
      ...snap,
      channels,
      gatewayPhoneSlots: snap.gatewayPhoneSlots.filter((item) => item === slot),
      phoneSlots: snap.phoneSlots.filter((item) => item === slot),
      lineSignals: snap.lineSignals.filter((signal) => callIds.has(signal.callId)),
    };
  }

  rememberStream(stream: LiveStream): void {
    this.liveStreams.add(stream);
  }

  forgetStream(stream: LiveStream): void {
    this.liveStreams.delete(stream);
  }

  /** SIGTERM path: drop SSE clients, the AMI socket, and the audio servers. The database closes after this. */
  shutdown(): void {
    for (const stream of [...this.liveStreams]) stream.end();
    this.liveStreams.clear();
    this.listeners.clear();
    this.ami?.stop();
    this.ami = null;
    this.amiState = "down";
    stopCallAudio();
  }

  private note(
    actor: AuditActor | null | undefined,
    action: string,
    subjectType: "gateway_phone" | "desk_user",
    subjectId: string,
    detail: string,
  ): void {
    new AuditLog(sqliteClient(this.db)).record({
      actor: actor ?? null,
      action,
      subjectType,
      subjectId,
      detail,
    });
  }

  private closeLiveStreams(userId: number, keepSessionId: string | null, payload: unknown): void {
    for (const stream of [...this.liveStreams]) {
      if (stream.userId !== userId) continue;
      if (keepSessionId && stream.sessionId === keepSessionId) continue;
      stream.push(payload);
      stream.end();
    }
  }

  trunkMode(): TrunkMode {
    const row = this.db.select().from(settings).where(eq(settings.key, "trunk_mode")).get();
    if (row?.value === "gateway" || row?.value === "infinix") return row.value;
    return "gateway";
  }

  userFromToken(token: string | null): UserRow | null {
    const auth = this.authenticate(token);
    return auth.user;
  }

  authenticate(token: string | null): AuthResult {
    if (!token) return { user: null, reason: "missing" };
    const secret = process.env.SESSION_SECRET;
    if (!secret) return { user: null, reason: "invalid" };
    const claims = readSession(token, secret);
    if (!claims) return { user: null, reason: "invalid" };
    const user = this.db.select().from(users).where(eq(users.id, claims.uid)).get();
    if (!user) return { user: null, reason: "invalid" };
    if (user.activeSessionId && user.activeSessionId !== claims.sid) return { user: null, reason: "replaced" };
    if (user.activeSessionId !== claims.sid) return { user: null, reason: "invalid" };
    return { user, sessionId: claims.sid };
  }

  login(username: string, password: string): { user: PublicUser; token: string } {
    const secret = process.env.SESSION_SECRET;
    if (!secret) throw new HttpError(500, "config", "Set SESSION_SECRET in the environment.");
    const user = this.db.select().from(users).where(eq(users.username, username)).get();
    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw new HttpError(401, "unauthorized", "That username or password is wrong.");
    }
    const sessionId = newSessionId();
    this.db.update(users).set({ activeSessionId: sessionId }).where(eq(users.id, user.id)).run();
    this.deskStore().closeOpenSessions(user.id, new Date(), "signed_in_elsewhere");
    this.endCallsForReplacedLogin(user.id);
    this.closeLiveStreams(user.id, sessionId, {
      event: "signed_out",
      code: "signed_out_elsewhere",
      message: SIGNED_OUT_ELSEWHERE,
    });
    const fresh = this.db.select().from(users).where(eq(users.id, user.id)).get() ?? user;
    return { user: this.present(fresh), token: signSession(user.id, sessionId, secret) };
  }

  logout(user: UserRow): void {
    this.deskLogout(user.id);
    this.db.update(users).set({ activeSessionId: null }).where(eq(users.id, user.id)).run();
    this.closeLiveStreams(user.id, null, { event: "signed_out", code: "unauthorized", message: "Sign in again." });
  }

  /**
   * Newest login ends the previous device's live call instead of handing the
   * media to the new browser. The new browser has no RTP session for that
   * channel, so leaving the leg up would bill a ghost call on the SIM.
   * The call row is closed immediately. A tracked Asterisk channel is hung up
   * in the background. Gateway phone PJSIP registrations are not rewritten.
   */
  private endCallsForReplacedLogin(userId: number): void {
    const open = this.db
      .select()
      .from(calls)
      .where(and(eq(calls.agentId, userId), isNull(calls.endedAt)))
      .all();
    for (const call of open) {
      const tracked = this.liveChannels.get(call.id);
      this.finishCall(call.id, call.disposition ?? undefined);
      if (process.env.AGENT_LINE_DISABLE_AMI === "1" && !tracked) continue;
      this.releaseReplacedChannel(call, tracked);
    }
  }

  private releaseReplacedChannel(call: CallRow, tracked?: string): void {
    const direction = call.direction;
    const mode = this.trunkMode();
    const targets = this.callMatchNumbers(call);
    void (async () => {
      const channels = new Set<string>();
      if (tracked) channels.add(tracked);
      if (process.env.AGENT_LINE_DISABLE_AMI !== "1") {
        const listed = await asteriskQuery("core show channels concise");
        if (listed) {
          for (const channel of hangupChannelsForCall(listed, direction, mode, targets, tracked)) channels.add(channel);
        }
      }
      for (const channel of channels) await this.dropLine(channel);
    })();
  }

  listCustomers(query: string) {
    const rows = this.db.select().from(customers).all();
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? rows.filter((row) => row.name.toLowerCase().includes(needle) || row.mobile.includes(needle))
      : rows;
    return filtered.map(publicCustomer);
  }

  lookupCustomer(rawNumber: string) {
    const rows = this.db.select().from(customers).all();
    const found = findCustomerByCaller(rows, rawNumber);
    return found ? publicCustomer(found) : null;
  }

  createCustomer(input: {
    name: string;
    mobile: string;
    city: string;
    orderRef: string;
    notes: string;
    callId?: number;
  }) {
    const parsed = parseNumber(input.mobile);
    if (!input.name || parsed.kind === "invalid") {
      throw new HttpError(400, "invalid", "A customer needs a name and a dialable mobile.");
    }
    const existing = findCustomerByCaller(this.db.select().from(customers).all(), parsed.stored);
    const row =
      existing ??
      this.db
        .insert(customers)
        .values({
          name: input.name,
          mobile: parsed.stored,
          city: input.city,
          orderRef: input.orderRef,
          notes: input.notes,
          createdAt: new Date().toISOString(),
        })
        .returning()
        .get();
    if (!row) throw new HttpError(500, "server", "The customer could not be saved.");
    if (input.callId) {
      this.db.update(calls).set({ customerId: row.id }).where(eq(calls.id, input.callId)).run();
    }
    return publicCustomer(row);
  }

  updateCustomer(id: number, patch: { name?: string; city?: string; orderRef?: string; notes?: string; mobile?: string }) {
    const current = this.db.select().from(customers).where(eq(customers.id, id)).get();
    if (!current) throw new HttpError(404, "not_found", "That customer does not exist.");
    const mobile = patch.mobile ? parseNumber(patch.mobile) : null;
    if (mobile && mobile.kind === "invalid") throw new HttpError(400, "invalid", "That mobile cannot be stored.");
    this.db
      .update(customers)
      .set({
        name: patch.name || current.name,
        city: patch.city ?? current.city,
        orderRef: patch.orderRef ?? current.orderRef,
        notes: patch.notes ?? current.notes,
        mobile: mobile?.stored ?? current.mobile,
      })
      .where(eq(customers.id, id))
      .run();
    return publicCustomer(this.db.select().from(customers).where(eq(customers.id, id)).get()!);
  }

  listCalls(actor: UserRow, customerId?: number) {
    const rows = this.db.select().from(calls).all().sort((a, b) => b.id - a.id);
    return rows
      .filter((row) => (actor.role === "admin" ? true : row.agentId === actor.id))
      .filter((row) => (customerId ? row.customerId === customerId : true))
      .slice(0, 200)
      .map((row) => this.scopeCall(actor, this.hydrateCall(row), row.simSlot));
  }

  private scopeCall(
    actor: UserRow,
    call: ReturnType<Runtime["hydrateCall"]>,
    simSlot: number | null,
  ): ReturnType<Runtime["hydrateCall"]> {
    if (actor.role === "admin") return call;
    const ownLine = actor.simSlot != null && simSlot === actor.simSlot;
    const agent = call.agent
      ? {
          ...call.agent,
          simSlot: call.agent.id === actor.id ? call.agent.simSlot : null,
          simNumber:
            call.agent.id === actor.id && call.agent.simSlot === actor.simSlot ? call.agent.simNumber : "",
        }
      : null;
    return {
      ...call,
      simSlot: ownLine ? call.simSlot : null,
      simNumber: ownLine ? call.simNumber : "",
      agent,
    };
  }

  async placeCall(user: UserRow, input: { number?: string; customerId?: number; confirmInternational?: boolean }) {
    if (user.role !== "agent") throw new HttpError(403, "forbidden", "Sign in as an agent to place a call.");
    if (!user.simSlot) throw new HttpError(400, "invalid", "An admin has not assigned a number to you.");
    if (!this.gatewayPhones().knownSlots().includes(user.simSlot)) {
      throw new HttpError(409, "line_not_connected", "Your line isn't connected.");
    }
    const openForAgent = this.db
      .select()
      .from(calls)
      .where(isNull(calls.endedAt))
      .all()
      .filter((row) => row.agentId === user.id);
    if (openForAgent.length > 0) {
      throw new HttpError(409, "line_busy", "Finish the open call on your line before placing another.");
    }
    const ownLine = this.board.find((channel) => channel.slot === user.simSlot);
    if (ownLine && ownLine.state !== "idle") {
      throw new HttpError(409, "line_busy", "Your line is not idle.");
    }
    const mode = this.trunkMode();
    if (mode === "gateway") {
      const gateway = gatewayConfig();
      if (!gateway.host || !gateway.username || !gateway.password) {
        throw new HttpError(409, "gateway_not_configured", "An admin must configure the GSM gateway before calls can be placed.");
      }
    }
    if (mode === "infinix" && !process.env.INFINIX_SIP_PASSWORD && !this.gatewayPhones().activeSlots().includes(user.simSlot)) {
      throw new HttpError(409, "phone_not_configured", "An admin must configure the Infinix SIP account before calls can be placed.");
    }
    const customer = input.customerId
      ? this.db.select().from(customers).where(eq(customers.id, input.customerId)).get()
      : undefined;
    const raw = input.number || customer?.mobile || "";
    const plan = planOutbound({
      rawNumber: raw,
      confirmInternational: Boolean(input.confirmInternational),
      channels: toHuntChannels(this.board),
      mode: this.trunkMode(),
      ownSlot: user.simSlot ?? undefined,
      gatewayPhoneSlots: this.gatewayPhones().activeSlots(),
    });
    if (!plan.ok) {
      const status = plan.reason === "lines_full" ? 409 : plan.reason === "confirm_international" ? 428 : 400;
      throw new HttpError(status, plan.reason, plan.message);
    }
    const duplicateWindowMs = 4000;
    const since = new Date(Date.now() - duplicateWindowMs).toISOString();
    const recentDup = this.db
      .select()
      .from(calls)
      .all()
      .find(
        (row) =>
          row.agentId === user.id &&
          row.remoteNumber === plan.parsed.stored &&
          row.startedAt >= since,
      );
    if (recentDup) {
      throw new HttpError(409, "duplicate_call", "That number was just dialed. Wait a moment before retrying.");
    }
    const call = this.db
      .insert(calls)
      .values({
        agentId: user.id,
        customerId: customer?.id ?? findCustomerByCaller(this.db.select().from(customers).all(), plan.parsed.stored)?.id ?? null,
        direction: "outbound",
        simSlot: plan.sim.slot,
        simNumber: plan.sim.e164,
        remoteNumber: plan.parsed.stored,
        startedAt: new Date().toISOString(),
        callStatus: "in_progress",
        note: "",
      })
      .returning()
      .get()!;
    this.board = reduceBoard(this.board, {
      type: "ringing",
      slot: plan.sim.slot,
      remoteNumber: plan.parsed.stored,
      direction: "outbound",
      callId: call.id,
    });
    try {
      const fields = originateFields(this.trunkMode(), user.sipUsername, plan.dial.target, plan.dial.callerId);
      await this.originate(
        fields,
        {
          DIALTARGET: plan.dial.target,
          SIM_SLOT: String(plan.sim.slot),
          SIM_NUMBER: plan.sim.e164,
          SIM_CALLERID: plan.dial.callerId,
          // Inherit onto the Infinix Dial leg for U(infinix-media^...).
          __AUDIO_ID: audioUuid(call.id),
          AUDIO_ID: audioUuid(call.id),
        },
        plan.sim.slot,
        call.id,
      );
    } catch (error) {
      this.finishCall(call.id, "no_answer", undefined, undefined, true);
      throw error;
    }
    this.publish();
    return { call: this.hydrateCall(call), sim: { slot: plan.sim.slot, e164: plan.sim.e164 } };
  }

  async simulateInbound(slot: number, callerNumber: string) {
    const parsed = parseNumber(callerNumber);
    if (parsed.kind === "invalid") throw new HttpError(400, "invalid", "That caller number cannot be used.");
    const channel = this.board.find((item) => item.slot === slot);
    if (!channel) throw new HttpError(400, "invalid", "Choose a SIM slot from 1 to 10.");
    if (channel.state !== "idle") throw new HttpError(409, "lines_full", "That line is busy.");
    const call = this.db
      .insert(calls)
      .values({
        direction: "inbound",
        simSlot: slot,
        simNumber: channel.e164,
        remoteNumber: parsed.stored,
        customerId: findCustomerByCaller(this.db.select().from(customers).all(), parsed.stored)?.id ?? null,
        startedAt: new Date().toISOString(),
        callStatus: "in_progress",
        note: "",
      })
      .returning()
      .get()!;
    this.board = reduceBoard(this.board, {
      type: "ringing",
      slot,
      remoteNumber: parsed.stored,
      direction: "inbound",
      callId: call.id,
    });
    try {
      await this.originate(
        {
          Channel: "Local/s@sim-customer",
          Context: "sim-inbound",
          Exten: simulateExtension(slot, parsed.gateway),
          Priority: "1",
          Async: "true",
          Timeout: "30000",
          CallerID: parsed.gateway,
        },
        { SIM_SLOT: String(slot), SIM_NUMBER: channel.e164 },
        slot,
        call.id,
      );
    } catch (error) {
      this.finishCall(call.id, "no_answer", undefined, undefined, true);
      throw error;
    }
    this.publish();
    return { call: this.hydrateCall(call), sim: { slot, e164: channel.e164 } };
  }

  async updateCall(
    user: UserRow,
    id: number,
    patch: {
      note?: string;
      disposition?: string;
      outcome?: string | null;
      outcomeNote?: string;
      end?: boolean;
      answer?: boolean;
      customerId?: number;
    },
  ) {
    const call = this.db.select().from(calls).where(eq(calls.id, id)).get();
    if (!call) throw new HttpError(404, "not_found", "That call does not exist.");
    if (user.role !== "admin" && call.agentId && call.agentId !== user.id) {
      throw new HttpError(403, "forbidden", "This call belongs to another agent.");
    }
    if (patch.disposition && !DISPOSITIONS.has(patch.disposition)) {
      throw new HttpError(400, "invalid", "Disposition must be answered, no answer, callback, or order confirmed.");
    }
    if (patch.outcome !== undefined && patch.outcome !== null && !isCallOutcome(patch.outcome)) {
      throw new HttpError(400, "invalid", "Outcome must be confirmed, on_hold, or cancelled.");
    }
    if (patch.answer) await this.answerInbound(user, call);
    if (patch.end) {
      console.log(`call ${id} hangup requested`);
      if (call.endedAt) {
        if (
          patch.note !== undefined ||
          patch.disposition ||
          patch.customerId !== undefined ||
          patch.outcome !== undefined ||
          patch.outcomeNote !== undefined
        ) {
          if (patch.outcome !== undefined) {
            this.applyOutcome(id, user, patch.outcome, patch.outcomeNote ?? call.outcomeNote);
          } else if (patch.outcomeNote !== undefined) {
            this.db.update(calls).set({ outcomeNote: patch.outcomeNote }).where(eq(calls.id, id)).run();
          }
          this.db
            .update(calls)
            .set({
              note: patch.note ?? call.note,
              disposition: patch.disposition ?? call.disposition,
              customerId: patch.customerId ?? call.customerId,
            })
            .where(eq(calls.id, id))
            .run();
        }
        this.publish();
        return this.hydrateCall(this.db.select().from(calls).where(eq(calls.id, id)).get()!);
      }
      const listed = await asteriskQuery("core show channels concise");
      const noLineChannels = listedHasLineChannel(listed) === false;
      if (noLineChannels) {
        this.liveChannels.delete(id);
        this.finishCall(id, patch.disposition ?? call.disposition ?? undefined, patch.note, patch.customerId);
      } else if (listed === null) {
        throw new HttpError(503, "hangup_pending", "Could not query Asterisk channels. Retry Hang up.");
      } else {
        await this.refreshCallChannel(id);
        const targets = this.callMatchNumbers(call);
        const channels = hangupChannelsForCall(
          listed,
          call.direction,
          this.trunkMode(),
          targets,
          this.liveChannels.get(id),
        );
        if (channels.length === 0) {
          throw new HttpError(
            503,
            "hangup_pending",
            "Asterisk has not identified channels for this call. You can retry Hang up.",
          );
        }
        console.log(`call ${id} hangup channels ${channels.join(", ")}`);
        for (const channel of channels) {
          await this.dropLine(channel);
        }
        if (this.trunkMode() === "infinix" && call.direction === "outbound") {
          for (let pass = 0; pass < 3; pass += 1) {
            const snapshot = await asteriskQuery("core show channels concise");
            const extra = everyInfinixOutboundChannel(snapshot ?? "");
            if (extra.length === 0) break;
            console.log(`call ${id} hangup pass ${pass + 1} infinix legs ${extra.join(", ")}`);
            for (const channel of extra) await this.dropLine(channel);
          }
        }
        hangupCallAudio(audioUuid(id));
        const after = await asteriskQuery("core show channels concise");
        const stillMatched =
          this.trunkMode() === "infinix" && call.direction === "outbound"
            ? everyInfinixOutboundChannel(after ?? "")
            : hangupChannelsForCall(after ?? "", call.direction, this.trunkMode(), targets);
        if (stillMatched.length > 0) {
          throw new HttpError(503, "hangup_pending", "Asterisk has not confirmed the call ended. You can retry Hang up.");
        }
        if (patch.outcome !== undefined) {
          this.applyOutcome(id, user, patch.outcome, patch.outcomeNote ?? call.outcomeNote);
        }
        this.liveChannels.delete(id);
        this.finishCall(id, patch.disposition ?? call.disposition ?? undefined, patch.note, patch.customerId);
      }
    }
    else {
      if (patch.outcome !== undefined) {
        this.applyOutcome(id, user, patch.outcome, patch.outcomeNote ?? call.outcomeNote);
      }
      this.db
        .update(calls)
        .set({
          note: patch.note ?? call.note,
          disposition: patch.disposition ?? call.disposition,
          customerId: patch.customerId ?? call.customerId,
          ...(patch.outcomeNote !== undefined ? { outcomeNote: patch.outcomeNote } : {}),
        })
        .where(eq(calls.id, id))
        .run();
    }
    this.publish();
    return this.hydrateCall(this.db.select().from(calls).where(eq(calls.id, id)).get()!);
  }

  saveSims(input: { slot: number; e164: string; dialPrefix: string; isPrimary: boolean }[]) {
    if (input.length !== 10) throw new HttpError(400, "invalid", "Save all ten SIM slots together.");
    const slots = new Set(input.map((item) => item.slot));
    if (slots.size !== 10 || input.some((item) => item.slot < 1 || item.slot > 10)) {
      throw new HttpError(400, "invalid", "Slots must be 1 through 10.");
    }
    if (input.filter((item) => item.isPrimary).length !== 1) {
      throw new HttpError(400, "invalid", "Mark exactly one primary SIM.");
    }
    const normalized = input.map((item) => {
      if (!item.e164.trim()) return { ...item, e164: "" };
      const parsed = parseNumber(item.e164);
      if (parsed.kind !== "pakistani") throw new HttpError(400, "invalid", `Slot ${item.slot} needs a Pakistani mobile.`);
      return { ...item, e164: parsed.stored };
    });
    for (const item of normalized) {
      this.db
        .update(sims)
        .set({ e164: item.e164, dialPrefix: item.dialPrefix, isPrimary: item.isPrimary })
        .where(eq(sims.slot, item.slot))
        .run();
    }
    this.board = reduceBoard(this.board, { type: "sims", sims: this.db.select().from(sims).all() });
    this.syncAsteriskFiles();
    this.publish();
    return this.board;
  }

  saveTrunkMode(mode: string): TrunkMode {
    if (mode !== "simulate" && mode !== "gateway" && mode !== "infinix") {
      throw new HttpError(400, "invalid", "Trunk mode is simulate, infinix, or gateway.");
    }
    if (mode === "simulate" && process.env.NODE_ENV === "production") {
      throw new HttpError(400, "invalid", "Simulation mode is available only in development.");
    }
    if (mode === "gateway") {
      const gateway = gatewayConfig();
      if (!gateway.host || !gateway.username || !gateway.password) {
        throw new HttpError(400, "gateway_not_configured", "Enter the GSM gateway host, SIP username, and password before selecting this route.");
      }
    }
    this.db.update(settings).set({ value: mode }).where(eq(settings.key, "trunk_mode")).run();
    this.syncAsteriskFiles();
    this.publish();
    return mode;
  }

  saveGateway(input: { host?: string; port?: string; username?: string; password?: string }) {
    if (input.password && /[\r\n;"]/.test(input.password)) {
      throw new HttpError(400, "invalid", "The SIP password cannot include quotes, semicolons, or line breaks.");
    }
    const next = {
      GATEWAY_HOST: input.host?.trim() ?? process.env.GATEWAY_HOST ?? "",
      GATEWAY_PORT: input.port?.trim() || process.env.GATEWAY_PORT || "5060",
      GATEWAY_USERNAME: input.username?.trim() ?? process.env.GATEWAY_USERNAME ?? "",
      GATEWAY_SIP_PASSWORD: input.password ? input.password : process.env.GATEWAY_SIP_PASSWORD ?? "",
    };
    const file = path.join(process.cwd(), "data", "gateway.env");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const body = Object.entries(next)
      .map(([key, value]) => `${key}=${value}`)
      .join("\n");
    fs.writeFileSync(file, `${body}\n`, { mode: 0o600 });
    Object.assign(process.env, next);
    this.syncAsteriskFiles();
    return {
      host: next.GATEWAY_HOST,
      port: next.GATEWAY_PORT,
      username: next.GATEWAY_USERNAME,
      passwordSet: Boolean(next.GATEWAY_SIP_PASSWORD),
    };
  }

  createAgent(input: { username: string; displayName: string; password: string; simSlot?: number | null }, actor?: AuditActor) {
    if (!/^[a-z][a-z0-9]{1,30}$/.test(input.username)) {
      throw new HttpError(400, "invalid", "Username must start with a letter and use lowercase letters or digits.");
    }
    if (input.password.length < 8) throw new HttpError(400, "invalid", "Use a password of at least 8 characters.");
    const row = this.insertUser({ ...input, role: "agent", simSlot: null });
    this.note(actor, "create", "desk_user", row.username, `Created desk user ${row.username}.`);
    if (input.simSlot) return this.assignSim(row.id, input.simSlot, actor);
    this.syncAsteriskFiles();
    void this.queueAdd(row);
    void this.reloadPjsip();
    return this.present(row);
  }

  assignSim(id: number, simSlot: number | null, actor?: AuditActor) {
    const user = this.db.select().from(users).where(eq(users.id, id)).get();
    if (!user || user.role !== "agent") throw new HttpError(404, "not_found", "That person does not exist.");
    if (simSlot !== null && (!Number.isInteger(simSlot) || simSlot < 1 || simSlot > 10)) {
      throw new HttpError(400, "invalid", "Choose a SIM from 1 to 10.");
    }
    if (simSlot !== null && !this.gatewayPhones().knownSlots().includes(simSlot)) {
      throw new HttpError(400, "line_missing", `Line ${simSlot} has no gateway phone. Add the phone before assigning it.`);
    }
    if (simSlot !== null) {
      const sim = this.db.select().from(sims).where(eq(sims.slot, simSlot)).get();
      if (!sim?.e164) throw new HttpError(400, "invalid", "That SIM has no number yet.");
      for (const holder of this.db.select().from(users).all()) {
        if (holder.simSlot === simSlot && holder.id !== id) {
          this.db.update(users).set({ simSlot: null }).where(eq(users.id, holder.id)).run();
          this.note(actor, "unassign", "desk_user", holder.username, `Unassigned ${holder.username} from line ${simSlot}.`);
        }
      }
    }
    const previous = user.simSlot;
    this.db.update(users).set({ simSlot }).where(eq(users.id, id)).run();
    if (previous !== simSlot) {
      this.note(
        actor,
        simSlot == null ? "unassign" : "assign",
        "desk_user",
        user.username,
        simSlot == null ? `Unassigned ${user.username} from line ${previous}.` : `Assigned ${user.username} to line ${simSlot}.`,
      );
    }
    this.syncAsteriskFiles();
    void this.queueAdd(user);
    void this.reloadPjsip();
    return this.present(this.db.select().from(users).where(eq(users.id, id)).get()!);
  }

  deleteAgent(id: number, actor?: AuditActor) {
    const user = this.db.select().from(users).where(eq(users.id, id)).get();
    if (!user || user.role !== "agent") throw new HttpError(404, "not_found", "That person does not exist.");
    this.db.delete(users).where(eq(users.id, id)).run();
    this.note(actor, "delete", "desk_user", user.username, `Removed desk user ${user.username}.`);
    this.syncAsteriskFiles();
    void this.reloadPjsip();
  }

  gatewayStatus() {
    const gateway = gatewayConfig();
    return {
      host: gateway.host,
      port: gateway.port,
      username: gateway.username,
      passwordSet: Boolean(gateway.password),
      trunkMode: this.trunkMode(),
      infinix: {
        username: "infinix",
        host: process.env.ASTERISK_EXTERNAL_IP || "",
        port: "5060",
        ready: Boolean(process.env.INFINIX_SIP_PASSWORD),
      },
    };
  }

  health() {
    const recordingsWarning = this.recordingDirectoryWarning();
    return {
      ok: true,
      ami: this.amiState,
      trunkMode: this.trunkMode(),
      sessionConfigured: Boolean(process.env.SESSION_SECRET),
      gatewayConfigured: Boolean(process.env.GATEWAY_HOST),
      infinixConfigured: Boolean(process.env.INFINIX_SIP_PASSWORD),
      adminReady: this.db.select().from(users).all().some((user) => user.role === "admin"),
      recordingsWritable: !recordingsWarning,
      recordingsWarning,
    };
  }

  private recordingDirectoryWarning(): string | null {
    const dir = recordingDir(this.db);
    let exists = false;
    let mode: number | undefined;
    let uid: number | undefined;
    let gid: number | undefined;
    try {
      const stat = fs.statSync(dir);
      exists = stat.isDirectory();
      mode = stat.mode;
      uid = stat.uid;
      gid = stat.gid;
    } catch {
      exists = false;
    }
    let asteriskUid: number | null = null;
    let asteriskGid: number | null = null;
    try {
      const ids = asteriskIdsFromPasswd(fs.readFileSync("/etc/passwd", "utf8"));
      asteriskUid = ids?.uid ?? null;
      asteriskGid = ids?.gid ?? null;
    } catch {
      asteriskUid = null;
      asteriskGid = null;
    }
    let aclText = "";
    if (exists) {
      try {
        aclText = execFileSync("getfacl", ["-p", dir], { encoding: "utf8", timeout: 1500, stdio: ["ignore", "pipe", "ignore"] });
      } catch {
        aclText = "";
      }
    }
    const recentSuccess = this.db
      .select()
      .from(callRecordings)
      .all()
      .some((row) => row.status === "ready" && (row.bytes ?? 0) > 0 && Date.now() - Date.parse(row.endedAt ?? row.startedAt ?? "") < 86_400_000);
    const warning = recordingWriteWarning({
      dir,
      exists,
      mode,
      uid,
      gid,
      asteriskUid,
      asteriskGid,
      aclText,
      recentSuccess,
    });
    if (warning && !this.recordingsWarningLogged) {
      this.recordingsWarningLogged = true;
      console.warn(warning);
    }
    return warning;
  }

  present(user: UserRow): PublicUser {
    const sim = user.simSlot ? this.db.select().from(sims).where(eq(sims.slot, user.simSlot)).get() : undefined;
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      simSlot: user.simSlot,
      simNumber: sim?.e164 ?? "",
    };
  }

  listLines() {
    const simRows = this.db.select().from(sims).all();
    const agents = this.db.select().from(users).all().filter((user) => user.role === "agent");
    return {
      lines: simRows.map((sim) => {
        const user = agents.find((agent) => agent.simSlot === sim.slot);
        return {
          slot: sim.slot,
          e164: sim.e164,
          isPrimary: sim.isPrimary,
          user: user ? this.present(user) : null,
          password: user ? this.issuedPasswords.get(user.id) ?? null : null,
        };
      }),
      agents: agents.filter((agent) => !agent.simSlot).map((agent) => this.present(agent)),
    };
  }

  callStats(now = new Date()) {
    const simRows = this.db.select().from(sims).all();
    const agentRows = this.db.select().from(users).all();
    const rows = this.db.select().from(calls).all();
    const tzRow = this.db.select().from(settings).where(eq(settings.key, "business_timezone")).get();
    const timeZone = businessTimeZone(tzRow?.value);
    return summarizeCalls(
      rows.map((row) => ({
        startedAt: row.answeredAt && row.talkSecondsVerified ? row.answeredAt : row.startedAt,
        endedAt: row.endedAt,
        direction: row.direction,
        simSlot: row.simSlot,
        simNumber: row.simNumber,
        agentName: agentRows.find((agent) => agent.id === row.agentId)?.displayName ?? "",
      })),
      simRows.map((sim) => ({ slot: sim.slot, e164: sim.e164 })),
      now,
      timeZone,
    );
  }

  callReports(
    actor: UserRow,
    query: { range?: string; from?: string; to?: string; agentId?: number; format?: string },
  ): { report?: ReturnType<typeof buildCallReport>; csv?: string } {
    const rangeKey = (query.range ?? "today") as ReportRangeKey;
    const tzRow = this.db.select().from(settings).where(eq(settings.key, "business_timezone")).get();
    const tz = businessTimeZone(tzRow?.value);
    const range = resolveReportRange(rangeKey, tz, new Date(), query.from, query.to);
    const rows = this.db.select().from(calls).all();
    const agents = this.db.select().from(users).all().filter((row) => row.role === "agent");
    const names = new Map(agents.map((agent) => [agent.id, agent.displayName]));
    let filterAgentId: number | null | undefined = query.agentId;
    if (actor.role !== "admin") filterAgentId = actor.id;
    else if (query.agentId) filterAgentId = query.agentId;
    const report = buildCallReport(rows, names, range, new Date(), filterAgentId);
    if (query.format === "csv") return { csv: reportToCsv(report) };
    return { report };
  }

  deskSnapshot(userId: number, now = new Date()): DeskTimerSnapshot | null {
    return this.deskStore().current(userId, now);
  }

  deskHeartbeat(userId: number, input: { presence?: unknown; onCall?: unknown }, now = new Date()): DeskTimerSnapshot {
    return this.deskStore().heartbeat(userId, input, now);
  }

  deskDisconnect(userId: number, now = new Date()): void {
    this.deskStore().disconnect(userId, now);
  }

  deskLogout(userId: number, now = new Date()): void {
    this.deskStore().logout(userId, now);
  }

  deskReport(
    query: { range?: string; from?: string; to?: string; agentId?: number; format?: string },
    now = new Date(),
  ): { report?: DeskReportPayload; csv?: string } {
    const report = this.deskStore().report(query, now);
    if (query.format === "csv") return { csv: deskReportToCsv(report) };
    return { report };
  }

  deskLive(now = new Date()): { timeZone: string; agents: DeskLiveRow[] } {
    return this.deskStore().live(now);
  }

  private deskStore(): DeskActivityStore {
    return new DeskActivityStore(this.db);
  }

  recordingInfo(actor: UserRow, callId: number) {
    const call = this.db.select().from(calls).where(eq(calls.id, callId)).get();
    if (!call) throw new HttpError(404, "not_found", "That call does not exist.");
    if (actor.role !== "admin" && call.agentId !== actor.id) {
      throw new HttpError(403, "forbidden", "This recording belongs to another agent.");
    }
    if (actor.role === "agent" && !agentRecordingsAllowed(this.db)) {
      throw new HttpError(403, "forbidden", "Recording playback is disabled for agents.");
    }
    const row = getRecordingRow(this.db, callId);
    if (!row) throw new HttpError(404, "not_found", "No recording for this call.");
    const ready = this.promoteRecording(callId, row.filePath, row.status, row.bytes);
    if (!ready) throw new HttpError(404, "not_found", "No recording for this call.");
    return { callId, bytes: ready.bytes, format: row.format };
  }

  recordingFile(actor: UserRow, callId: number, action: "play" | "download"): { path: string; mime: string } {
    this.recordingInfo(actor, callId);
    const row = getRecordingRow(this.db, callId)!;
    const ready = this.promoteRecording(callId, row.filePath, row.status, row.bytes);
    if (!ready || !fs.existsSync(ready.path)) throw new HttpError(404, "not_found", "Recording file is missing.");
    logRecordingAccess(this.db, callId, actor.id, action);
    return { path: ready.path, mime: ready.path.toLowerCase().endsWith(".wav") ? "audio/wav" : "audio/basic" };
  }

  private promoteRecording(
    callId: number,
    storedPath: string,
    status: string,
    bytes: number | null,
  ): { path: string; bytes: number } | null {
    const found = this.locateRecording(storedPath);
    if (!found) return status === "ready" && storedPath && bytes && bytes > 0 ? { path: storedPath, bytes } : null;
    if (status !== "ready" || storedPath !== found.path || bytes !== found.bytes) {
      this.db
        .update(callRecordings)
        .set({ filePath: found.path, bytes: found.bytes, status: "ready", error: "" })
        .where(eq(callRecordings.callId, callId))
        .run();
    }
    return found;
  }

  private locateRecording(storedPath: string): { path: string; bytes: number } | null {
    const files = recordingLookupPaths(storedPath).flatMap((filePath) => {
      try {
        if (!fs.existsSync(filePath)) return [];
        return [{ path: filePath, bytes: fs.statSync(filePath).size }];
      } catch {
        return [];
      }
    });
    return pickRecordingFile(files);
  }

  async recordingAdminStatus() {
    const dir = recordingDir(this.db);
    const bytes = diskUsageBytes(dir);
    const freeBytes = partitionFreeBytes(dir);
    const warning = recordingDiskWarning(dir, bytes);
    const disclaimer = recordingDisclaimerEnabled(this.db);
    const listing = await asteriskText("core show file custom/call-recording-notice");
    const noticeWarning = recordingNoticeWarning(disclaimer, recordingNoticePresent(listing));
    if (noticeWarning && !this.noticeWarningLogged) {
      this.noticeWarningLogged = true;
      console.warn(noticeWarning);
    }
    return {
      bytes,
      bytesFormatted: formatBytes(bytes),
      freeBytes,
      freeBytesFormatted: freeBytes === null ? null : formatBytes(freeBytes),
      retentionDays: retentionDays(this.db),
      agentRecordingsAllowed: agentRecordingsAllowed(this.db),
      recordingDisclaimerEnabled: disclaimer,
      dir,
      diskWarning: warning.warn,
      diskWarningMessage: warning.message,
      recordingNoticeWarning: noticeWarning,
    };
  }

  updateRecordingSettings(patch: { agentRecordingsAllowed?: boolean; recordingDisclaimerEnabled?: boolean }) {
    if (patch.agentRecordingsAllowed !== undefined) {
      setSetting(this.db, "agent_recordings_allowed", patch.agentRecordingsAllowed ? "1" : "0");
    }
    if (patch.recordingDisclaimerEnabled !== undefined) {
      setSetting(this.db, "recording_disclaimer_enabled", patch.recordingDisclaimerEnabled ? "1" : "0");
      this.syncAsteriskFiles();
    }
    return this.recordingAdminStatus();
  }

  resetAgentPassword(id: number) {
    const user = this.db.select().from(users).where(eq(users.id, id)).get();
    if (!user || user.role !== "agent") throw new HttpError(404, "not_found", "That agent does not exist.");
    const password = issuePassword();
    this.db.update(users).set({ passwordHash: hashPassword(password) }).where(eq(users.id, id)).run();
    this.issuedPasswords.set(id, password);
    return { username: user.username, password, simSlot: user.simSlot };
  }

  private insertUser(input: {
    username: string;
    displayName: string;
    password: string;
    role: string;
    simSlot?: number | null;
  }): UserRow {
    return this.db
      .insert(users)
      .values({
        username: input.username,
        displayName: input.displayName,
        passwordHash: hashPassword(input.password),
        role: input.role,
        sipUsername: input.username,
        sipPassword: sipPassword(),
        simSlot: input.simSlot ?? null,
      })
      .returning()
      .get()!;
  }

  private loadBoard(): BoardChannel[] {
    let board = reduceBoard(initialBoard(), { type: "sims", sims: this.db.select().from(sims).all() });
    const open = this.db.select().from(calls).where(isNull(calls.endedAt)).all();
    for (const call of open) {
      if (!call.simSlot) continue;
      const agent = call.agentId ? this.db.select().from(users).where(eq(users.id, call.agentId)).get() : undefined;
      if (call.answeredAt) {
        board = reduceBoard(board, {
          type: "answered",
          slot: call.simSlot,
          agentName: agent?.displayName ?? "Agent",
          agentUsername: agent?.sipUsername ?? "",
        });
      } else {
        board = reduceBoard(board, {
          type: "ringing",
          slot: call.simSlot,
          remoteNumber: call.remoteNumber,
          direction: call.direction === "outbound" ? "outbound" : "inbound",
          callId: call.id,
        });
      }
    }
    return board;
  }

  private hydrateCall(call: CallRow) {
    const agent = call.agentId ? this.db.select().from(users).where(eq(users.id, call.agentId)).get() : undefined;
    const customer = call.customerId ? this.db.select().from(customers).where(eq(customers.id, call.customerId)).get() : undefined;
    const now = new Date();
    const recording = getRecordingRow(this.db, call.id);
    return {
      id: call.id,
      direction: call.direction,
      simSlot: call.simSlot,
      simNumber: call.simNumber,
      remoteNumber: call.remoteNumber,
      startedAt: call.startedAt,
      answeredAt: normalizeCallInstant(call.answeredAt),
      endedAt: normalizeCallInstant(call.endedAt),
      talkSecondsVerified: Boolean(call.talkSecondsVerified),
      talkSeconds: verifiedTalkSeconds(call.answeredAt, call.endedAt, now),
      callStatus: call.callStatus ?? inferCallStatusFromLegacy(call.disposition, call.endedAt),
      disposition: call.disposition,
      outcome: call.outcome,
      outcomeNote: call.outcomeNote,
      note: call.note,
      agent: agent ? this.present(agent) : null,
      customer: customer ? publicCustomer(customer) : null,
      lineSignal: this.lineSignals.get(call.id)?.state ?? null,
      hasRecording: recording?.status === "ready",
    };
  }

  /** Record what the shop phone line is doing so the desk can play ringback/busy tones. */
  private noteLineSignal(callId: number | null | undefined, state: LineSignalState | null): void {
    if (!callId || !state) return;
    const previous = this.lineSignals.get(callId)?.state;
    const next = mergeLineSignal(previous, state);
    if (next === previous) return;
    this.lineSignals.delete(callId);
    this.lineSignals.set(callId, { callId, state: next, at: new Date().toISOString() });
    while (this.lineSignals.size > 20) {
      const oldest = this.lineSignals.keys().next().value;
      if (oldest === undefined) break;
      this.lineSignals.delete(oldest);
    }
    console.log(`call ${callId} line ${next}`);
    this.publish();
  }

  private recordCallAnswered(callId: number, channel?: string, source: "line_answered" | "agent_answer" | "dial_answer" = "line_answered"): void {
    const call = this.db.select().from(calls).where(eq(calls.id, callId)).get();
    if (!call || call.endedAt) return;
    const now = new Date().toISOString();
    if (!call.answeredAt) {
      this.db
        .update(calls)
        .set({
          answeredAt: now,
          talkSecondsVerified: true,
          callStatus: "answered",
        })
        .where(eq(calls.id, callId))
        .run();
      console.log(`call ${callId} answered_at ${source}`);
    }
    const slot =
      this.board.find((channel) => channel.callId === callId && channel.state !== "idle") ??
      this.board.find((channel) => channel.state === "ringing" && channel.callId === callId) ??
      (call.simSlot ? this.board.find((channel) => channel.slot === call.simSlot) : undefined);
    const agent = call.agentId ? this.db.select().from(users).where(eq(users.id, call.agentId)).get() : undefined;
    if (slot) {
      this.board = reduceBoard(this.board, {
        type: "answered",
        slot: slot.slot,
        agentName: agent?.displayName ?? "Agent",
        agentUsername: agent?.sipUsername ?? "",
      });
    }
    this.noteLineSignal(callId, "answered");
    void this.startRecording(callId, channel);
    this.publish();
  }

  private applyOutcome(callId: number, user: UserRow, outcome: string | null, note: string): void {
    const at = new Date().toISOString();
    this.db
      .update(calls)
      .set({
        outcome: outcome || null,
        outcomeNote: note ?? "",
        outcomeSetAt: at,
        outcomeSetBy: user.id,
      })
      .where(eq(calls.id, callId))
      .run();
    this.db
      .insert(callOutcomeHistory)
      .values({
        callId,
        userId: user.id,
        outcome: outcome || null,
        note: note ?? "",
        createdAt: at,
      })
      .run();
  }

  private async startRecording(callId: number, channel?: string): Promise<void> {
    try {
      const existing = getRecordingRow(this.db, callId);
      if (existing?.status === "ready" || existing?.status === "recording") return;
      const resolvedChannel = channel ?? this.liveChannels.get(callId);
      if (!resolvedChannel || !this.ami || this.amiState !== "up") return;
      const dir = recordingDir(this.db);
      const filePath = recordingFileForCall(callId, dir);
      const monitor = mixMonitorAction(filePath);
      await this.ami.action({
        Action: "MixMonitor",
        Channel: resolvedChannel,
        File: monitor.File,
      });
      const startedAt = new Date().toISOString();
      const prior = getRecordingRow(this.db, callId);
      if (prior) {
        this.db
          .update(callRecordings)
          .set({ filePath: monitor.File, status: "recording", startedAt, error: "" })
          .where(eq(callRecordings.callId, callId))
          .run();
      } else {
        this.db
          .insert(callRecordings)
          .values({
            callId,
            filePath: monitor.File,
            format: "wav",
            status: "recording",
            startedAt,
          })
          .run();
      }
      this.recordingFiles.set(callId, monitor.File);
      console.log(`call ${callId} recording started`);
    } catch (error) {
      console.warn(`call ${callId} recording failed`, error instanceof Error ? error.message : error);
      const prior = getRecordingRow(this.db, callId);
      const fail = {
        status: "failed" as const,
        error: error instanceof Error ? error.message : "record_failed",
        startedAt: new Date().toISOString(),
      };
      if (prior) {
        this.db.update(callRecordings).set(fail).where(eq(callRecordings.callId, callId)).run();
      } else {
        this.db
          .insert(callRecordings)
          .values({ callId, filePath: "", format: "wav", ...fail })
          .run();
      }
    }
  }

  private async stopRecording(callId: number): Promise<void> {
    const row = getRecordingRow(this.db, callId);
    if (!row) return;
    const channel = this.liveChannels.get(callId);
    try {
      if (channel && this.ami && this.amiState === "up") {
        await this.ami.action({ Action: "StopMixMonitor", Channel: channel });
      }
    } catch {
      // channel may already be gone
    }
    const stored = row.filePath || this.recordingFiles.get(callId) || "";
    await delay(400);
    const found = this.locateRecording(stored);
    const status = found ? "ready" : row.status === "recording" ? "failed" : row.status;
    this.db
      .update(callRecordings)
      .set({
        filePath: found?.path ?? stored,
        endedAt: new Date().toISOString(),
        bytes: found?.bytes ?? row.bytes,
        status,
        error: status === "ready" ? "" : row.error || "empty_recording",
      })
      .where(eq(callRecordings.callId, callId))
      .run();
    this.recordingFiles.delete(callId);
  }

  private async pruneRecordings(): Promise<void> {
    const { pruneOldRecordings } = await import("./recordings");
    pruneOldRecordings(this.db);
  }

  private finishCall(id: number, disposition?: string, note?: string, customerId?: number, drop = false): void {
    const call = this.db.select().from(calls).where(eq(calls.id, id)).get();
    if (!call) return;
    if (drop && !call.endedAt) {
      void (async () => {
        let channel = this.liveChannels.get(id);
        if (!channel) {
          await this.refreshCallChannel(id);
          channel = this.liveChannels.get(id);
        }
        const gone = await this.dropLine(channel);
        if (!gone) return;
        this.liveChannels.delete(id);
        this.finishCall(id, disposition, note, customerId);
      })();
      return;
    }
    hangupCallAudio(audioUuid(id));
    void this.stopRecording(id);
    const elapsedMs = Number.isFinite(Date.parse(call.startedAt)) ? Date.now() - Date.parse(call.startedAt) : 0;
    const finished = resolveFinishedCall({
      direction: call.direction,
      answeredAt: call.answeredAt,
      storedDisposition: call.disposition,
      requestedDisposition: disposition ?? null,
      signal: this.lineSignals.get(id)?.state ?? null,
      elapsedMs,
      hangupCause: this.hangupCauses.get(id) ?? null,
      causeText: this.hangupCauseText.get(id) ?? null,
      dialStatus: this.dialStatuses.get(id) ?? null,
    });
    console.log(
      `call ${id} hangup cause ${this.hangupCauses.get(id) ?? "none"} (${this.hangupCauseText.get(id) ?? ""}) dial ${this.dialStatuses.get(id) ?? "none"} -> ${finished.callStatus} disposition ${finished.disposition ?? ""}`,
    );
    this.hangupCauses.delete(id);
    this.hangupCauseText.delete(id);
    this.dialStatuses.delete(id);
    const endedAt = call.endedAt ?? new Date().toISOString();
    const callStatus = finished.callStatus;
    this.db
      .update(calls)
      .set({
        endedAt,
        disposition: finished.disposition,
        callStatus,
        note: note ?? call.note,
        customerId: customerId ?? call.customerId,
      })
      .where(eq(calls.id, id))
      .run();
    this.lineSignals.delete(id);
    if (call.simSlot) this.board = reduceBoard(this.board, { type: "idle", slot: call.simSlot });
    const channel = this.liveChannels.get(id);
    this.liveChannels.delete(id);
    const alreadyEnded = Boolean(call.endedAt);
    if (!alreadyEnded && drop) void this.dropLine(channel);
    this.publish();
  }

  private async dropLine(channel?: string): Promise<boolean> {
    if (!channel) return false;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const present = await this.hasAsteriskChannel(channel);
      if (present === null) return false;
      if (!present) return true;
      if (this.ami && this.amiState === "up") {
        try {
          await this.ami.action({ Action: "Hangup", Channel: channel, Cause: "16" });
        } catch {
          // The CLI hangup below still runs.
        }
      }
      await asteriskCli(`channel request hangup ${channel}`);
      await delay(500);
    }
    return (await this.hasAsteriskChannel(channel)) === false;
  }

  private hasAsteriskChannel(channel: string): Promise<boolean | null> {
    return asteriskHasChannel(asteriskQuery, channel);
  }

  private phoneBook: GatewayPhoneBook | undefined;
  private healthBook: GatewayHealthBook | undefined;

  private gatewayPhones(): GatewayPhoneBook {
    if (!this.phoneBook) this.phoneBook = new GatewayPhoneBook(sqliteClient(this.db));
    return this.phoneBook;
  }

  /** Slots that have a gateway phone row. Used by the admin agents list. */
  knownGatewaySlots(): number[] {
    return this.gatewayPhones().knownSlots();
  }

  private gatewayHealth(): GatewayHealthBook {
    if (!this.healthBook) this.healthBook = new GatewayHealthBook(sqliteClient(this.db));
    return this.healthBook;
  }

  async listGatewayPhones() {
    const listing = await asteriskText("pjsip show contacts");
    const live = parseGatewayContacts(listing);
    const seenAt = new Date().toISOString();
    this.gatewayPhones().observe(
      live.filter((contact) => contact.registered).map((contact) => ({ ...contact, seenAt })),
    );
    const numbers = new Map(this.db.select().from(sims).all().map((sim) => [sim.slot, sim.e164]));
    const summaries = this.gatewayHealth().summaries();
    return {
      phones: this.gatewayPhones().list(live).map((phone) => {
        const health = summaries.get(phone.slot);
        return {
          ...phone,
          simNumber: numbers.get(phone.slot) ?? "",
          lastSeen: laterTimestamp(phone.lastSeen, health?.reportedAt ?? null),
          summary: health?.summary ?? "unknown",
          reportedAt: health?.reportedAt ?? null,
          reasons: health?.reasons ?? ["This phone has not sent a health report yet."],
        };
      }),
      defaults: this.gatewayPhoneDefaults(),
    };
  }

  private gatewayPhoneDefaults(): { transport: "tls"; host: string; tlsPort: number; udpPort: number } {
    let host = DEFAULT_GATEWAY_TLS_HOST;
    try {
      host = gatewaySipHost("tls", gatewaySipCandidates("tls", process.env.ASTERISK_PUBLIC_HOST ?? "", DEFAULT_GATEWAY_TLS_HOST));
    } catch {
      host = DEFAULT_GATEWAY_TLS_HOST;
    }
    return { transport: "tls", host, tlsPort: gatewaySipPort("tls"), udpPort: gatewaySipPort("udp") };
  }

  acceptGatewayHealth(username: string, password: string, report: unknown) {
    const body = report && typeof report === "object" && !Array.isArray(report) ? report : {};
    return this.gatewayHealth().accept(username, password, body);
  }

  gatewayPhoneHealth(slot: number) {
    const phone = this.gatewayPhones().list().find((item) => item.slot === slot);
    if (!phone) throw new GatewayPhoneError("That line has no gateway phone.", 404);
    const snap = this.gatewayHealth().snapshot(slot);
    return { ...snap, username: phone.username };
  }

  enqueueGatewayCommand(slot: number, command: string) {
    return this.gatewayHealth().enqueue(slot, command);
  }

  gatewayPhoneTransport(slot: number) {
    const phone = this.gatewayPhones().list().find((item) => item.slot === slot);
    if (!phone) throw new GatewayPhoneError("That line has no gateway phone.", 404);
    return phone.transport;
  }

  gatewayTransportForToken(token: string) {
    return this.gatewayPhones().transportForToken(token);
  }

  classifyGatewayProvision(token: string) {
    return this.gatewayPhones().classifyProvision(token);
  }

  setGatewayOutboundSim(slot: number, simSlot: number, actor?: AuditActor) {
    const phone = this.gatewayPhones().setOutboundSim(slot, simSlot);
    this.note(actor, "slot_change", "gateway_phone", String(slot), `Set line ${slot} outbound SIM to ${simSlot + 1}.`);
    this.syncAsteriskFiles();
    return { phone };
  }

  createGatewayPhone(slot: number, transport: string, actor?: AuditActor) {
    const created = this.gatewayPhones().create({ slot, transport: transport || "tls" });
    this.note(actor, "create", "gateway_phone", String(slot), `Created gateway phone ${created.phone.username} on line ${slot}.`);
    this.syncAsteriskFiles();
    void this.reloadPjsip();
    return created;
  }

  rotateGatewayPhone(slot: number, actor?: AuditActor) {
    const rotated = this.gatewayPhones().rotate(slot);
    this.note(actor, "slot_change", "gateway_phone", String(slot), `Rotated the sign-in secret for line ${slot}.`);
    this.syncAsteriskFiles();
    void this.reloadPjsip();
    return rotated;
  }

  setGatewayPhoneEnabled(slot: number, enabled: boolean, actor?: AuditActor) {
    const phone = this.gatewayPhones().setEnabled(slot, enabled);
    this.note(actor, "slot_change", "gateway_phone", String(slot), `${enabled ? "Enabled" : "Disabled"} line ${slot}.`);
    this.syncAsteriskFiles();
    void this.reloadPjsip();
    return { phone };
  }

  setGatewayPhoneTransport(slot: number, transport: string, input: { host: string; port: number; httpsPort?: number }, actor?: AuditActor) {
    const phone = this.gatewayPhones().setTransport(slot, transport);
    this.syncAsteriskFiles();
    void this.reloadPjsip();
    const invite = this.gatewayPhones().createInvite({ slot, ...input });
    this.note(actor, "reinvite", "gateway_phone", String(slot), `Changed line ${slot} transport to ${phone.transport} and issued a new invite.`);
    return { phone, invite };
  }

  createGatewayInvite(slot: number, input: { host: string; port: number; httpsPort?: number }, actor?: AuditActor) {
    const invite = this.gatewayPhones().createInvite({ ...input, slot });
    this.note(actor, "reinvite", "gateway_phone", String(slot), `Re-invited line ${slot}.`);
    return invite;
  }

  revokeGatewayInvite(slot: number) {
    return this.gatewayPhones().revokeInvite(slot);
  }

  gatewayInvitePage(token: string) {
    return this.gatewayPhones().invitePage(token);
  }

  issueGatewayPhone(slot: number, input: { transport: string; host: string; port: number; httpsPort?: number }, actor?: AuditActor) {
    const ticket = this.gatewayPhones().provision({ slot, ...input });
    this.note(actor, "reinvite", "gateway_phone", String(slot), `Re-invited line ${slot}.`);
    this.syncAsteriskFiles();
    void this.reloadPjsip();
    return ticket;
  }

  redeemGatewayPhone(token: string, host: string, port: number, tlsVerify = false) {
    const redeemed = this.gatewayPhones().redeem(token, host, port, "", tlsVerify);
    const sim = this.db.select().from(sims).where(eq(sims.slot, redeemed.slot)).get();
    this.syncAsteriskFiles();
    void this.reloadPjsip();
    return { ...redeemed, simNumber: sim?.e164 ?? "" };
  }

  removeGatewayPhone(slot: number, actor?: AuditActor) {
    const identity = this.gatewayPhones().identity(slot);
    const holders = this.db
      .select()
      .from(users)
      .all()
      .filter((person) => person.role === "agent" && person.simSlot === slot);
    for (const holder of holders) {
      this.db.update(users).set({ simSlot: null }).where(eq(users.id, holder.id)).run();
    }
    this.gatewayPhones().remove(slot);
    this.note(actor, "delete", "gateway_phone", String(slot), `Deleted gateway phone ${identity?.username ?? `line ${slot}`} on line ${slot}.`);
    for (const holder of holders) {
      this.note(actor, "unassign", "desk_user", holder.username, `Unassigned ${holder.username} because line ${slot} was deleted.`);
    }
    this.syncAsteriskFiles();
    void this.reloadPjsip();
    return { ok: true as const, unassigned: holders.map((holder) => holder.displayName) };
  }

  auditEntries(limit = 100) {
    return new AuditLog(sqliteClient(this.db)).list(limit);
  }

  private syncAsteriskFiles(): void {
    const people = this.db.select().from(users).all();
    const simRows = this.db.select().from(sims).all();
    const agents = people
      .filter((user) => user.role === "agent")
      .map((user) => ({ sipUsername: user.sipUsername, sipPassword: user.sipPassword }));
    const routes = simRows.flatMap((sim) => {
      const owner = people.find((user) => user.role === "agent" && user.simSlot === sim.slot);
      if (!owner || !sim.e164) return [];
      return [{ slot: sim.slot, sipUsername: owner.sipUsername, dids: dialedNumbers(sim.e164) }];
    });
    const phones = this.gatewayPhones().accounts();
    const changed = writeAsteriskGenerated(
      asteriskConfigRoot(),
      agents,
      gatewayConfig(),
      routes,
      process.env.INFINIX_SIP_PASSWORD ?? "",
      renderGatewayPhones(phones),
      renderGatewayOutboundSlots(phones),
      renderRecordingNotice(recordingDisclaimerEnabled(this.db)),
    );
    if (!changed) return;
    void asteriskCli("dialplan reload");
    void asteriskCli("pjsip reload");
  }

  private connectAmi(): void {
    const secret = process.env.AMI_SECRET;
    if (!secret || process.env.AGENT_LINE_DISABLE_AMI === "1") return;
    const client = new AmiClient({
      host: process.env.AMI_HOST || "127.0.0.1",
      port: Number(process.env.AMI_PORT || 5038),
      username: process.env.AMI_USERNAME || "portal",
      secret,
    });
    client.on("ready", () => {
      this.amiState = "up";
      void this.queueAddAll();
      void this.reconcileOpenCalls();
    });
    client.on("down", () => {
      this.amiState = "down";
      this.publish();
    });
    client.on("event", (frame: AmiFrame) => this.onAmi(frame));
    client.start();
    this.ami = client;
  }

  private async originate(
    fields: Record<string, string>,
    variables: Record<string, string>,
    slot: number,
    callId: number,
  ): Promise<void> {
    if (!this.ami || this.amiState !== "up") {
      throw new HttpError(503, "asterisk_unavailable", "The PBX is not reachable. Start Asterisk and try again.");
    }
    await this.ami.action({ Action: "Originate", ...fields }, variables, 8000, (actionId) => {
      this.pending.set(actionId, { slot, callId });
    });
  }

  private pending = new Map<string, { slot: number; callId: number }>();
  private liveChannels = new Map<number, string>();
  private hangupCauses = new Map<number, string>();
  private hangupCauseText = new Map<number, string>();
  private dialStatuses = new Map<number, string>();
  private recordingsWarningLogged = false;
  private noticeWarningLogged = false;

  private onAmi(frame: AmiFrame): void {
    if (frame.Event === "OriginateResponse" && frame.ActionID) {
      const pending = this.pending.get(frame.ActionID);
      this.pending.delete(frame.ActionID);
      if (!pending) return;
      if (frame.Response === "Failure") this.finishCall(pending.callId, "no_answer");
      else if (frame.Channel) {
        this.liveChannels.set(pending.callId, frame.Channel);
        void this.finishIfLineGone(pending.callId, frame.Channel);
      }
      return;
    }
    if (frame.Event === "AgentConnect") {
      const username = sipUser(frame.Interface) || sipUser(frame.MemberName) || sipUser(frame.DestChannel);
      const caller = frame.CallerIDNum ? parseNumber(frame.CallerIDNum).stored : "";
      const slot = this.board.find(
        (channel) => channel.state === "ringing" && (!caller || channel.remoteNumber === caller),
      );
      const agent = username ? this.db.select().from(users).where(eq(users.sipUsername, username)).get() : undefined;
      if (slot && agent) {
        this.board = reduceBoard(this.board, {
          type: "answered",
          slot: slot.slot,
          agentName: agent.displayName,
          agentUsername: agent.sipUsername,
        });
        if (slot.callId) this.db.update(calls).set({ agentId: agent.id }).where(eq(calls.id, slot.callId)).run();
        this.publish();
      }
      return;
    }
    if (frame.Event === "UserEvent" && frame.UserEvent === "SimReport" && frame.Direction === "inbound") {
      const callId = this.noteInbound(frame.Slot, frame.Caller);
      if (callId && frame.Channel) this.liveChannels.set(callId, frame.Channel);
      return;
    }
    if (frame.Event === "UserEvent" && frame.UserEvent === "LineAnswered") {
      const callId = frame.AudioId ? callIdFromUuid(frame.AudioId) : null;
      if (callId) this.recordCallAnswered(callId, frame.Channel, "line_answered");
      return;
    }
    if (frame.Event === "UserEvent" && frame.UserEvent === "LineDialResult") {
      const callId = frame.AudioId ? callIdFromUuid(frame.AudioId) : null;
      const status = (frame.DialStatus ?? "").trim().toUpperCase();
      if (status === "ANSWER") {
        if (callId) this.recordCallAnswered(callId, frame.Channel, "dial_answer");
        return;
      }
      if (callId && frame.DialStatus) this.dialStatuses.set(callId, frame.DialStatus);
      const signal = lineSignalFromDialStatus(frame.DialStatus);
      if (signal === "no_answer" && callId) {
        if (this.lineSignals.get(callId)?.state === "answered") return;
      }
      this.noteLineSignal(callId, signal);
      return;
    }
    if (frame.Event === "Newstate" && frame.ChannelStateDesc === "Ringing" && isHandsetEndpoint(sipUser(frame.Channel))) {
      // The phone sent SIP 180: the GSM callee is really ringing now.
      const slot = this.board.find(
        (channel) => channel.state === "ringing" && channel.direction === "outbound" && channel.callId,
      );
      this.noteLineSignal(slot?.callId, "ringing");
      return;
    }
    if (frame.Event === "Newstate" && frame.ChannelStateDesc === "Up") {
      const username = sipUser(frame.Channel);
      if (!isHandsetEndpoint(username)) this.noteAgentAnswer(username);
      return;
    }
    if (frame.Event === "Hangup") {
      const name = frame.Channel || "";
      let callId = this.callIdForChannel(name);
      if (!callId) {
        const boardCallId = this.board.find((channel) => channel.callId && channel.state !== "idle")?.callId;
        if (boardCallId) {
          const open = this.db.select().from(calls).where(eq(calls.id, boardCallId)).get();
          if (open && !open.endedAt) callId = boardCallId;
        }
      }
      if (callId) {
        if (frame.Cause) this.hangupCauses.set(callId, frame.Cause);
        const causeText = frame["Cause-txt"] || frame.CauseTxt || "";
        if (causeText) this.hangupCauseText.set(callId, causeText);
        console.log(`call ${callId} hangup ${name} cause ${frame.Cause ?? "none"} ${causeText}`.trim());
        void this.finishIfLineGone(callId, name);
        return;
      }
      const username = sipUser(name);
      if (username) return;
      const caller = frame.CallerIDNum ? parseNumber(frame.CallerIDNum).stored : "";
      const ringing = this.board.find((channel) => channel.state === "ringing" && caller && channel.remoteNumber === caller);
      if (ringing?.callId) void this.finishIfLineGone(ringing.callId, frame.Channel || "", "no_answer");
      const busy = this.board.find((channel) => channel.state === "busy" && channel.callId);
      if (busy?.callId) void this.finishIfLineGone(busy.callId, name);
    }
  }

  private callIdForChannel(name: string): number | undefined {
    for (const [id, channel] of this.liveChannels) if (channel === name) return id;
    return undefined;
  }

  private async finishIfLineGone(callId: number, channel: string, disposition?: string): Promise<void> {
    if (!channel) return;
    await delay(700);
    if ((await this.hasAsteriskChannel(channel)) !== false) return;
    await delay(500);
    if ((await this.hasAsteriskChannel(channel)) !== false) return;
    const call = this.db.select().from(calls).where(eq(calls.id, callId)).get();
    if (!call || call.endedAt) return;
    this.finishCall(callId, disposition ?? call.disposition ?? undefined);
  }

  private callMatchNumbers(call: { remoteNumber: string }): string[] {
    const parsed = parseNumber(call.remoteNumber);
    return parsed.kind === "pakistani"
      ? [parsed.gateway, parsed.stored.replace(/\D/g, "")]
      : [call.remoteNumber.replace(/\D/g, "")];
  }

  private callGoneFromPbx(
    call: { direction: string; remoteNumber: string },
    listed: string | null,
  ): boolean | null {
    const hasLine = listedHasLineChannel(listed);
    if (hasLine === null) return null;
    if (!hasLine) return true;
    if (listed === null) return null;
    const matches = matchingLineChannels(listed, call.direction, this.trunkMode(), this.callMatchNumbers(call));
    return matches.length === 0;
  }

  private async refreshCallChannel(callId: number): Promise<void> {
    const call = this.db.select().from(calls).where(eq(calls.id, callId)).get();
    if (!call || call.endedAt) return;
    const listed = await asteriskQuery("core show channels concise");
    if (listed === null) return;
    const matches = matchingLineChannels(listed, call.direction, this.trunkMode(), this.callMatchNumbers(call));
    if (matches.length === 1) this.liveChannels.set(callId, matches[0]);
  }

  private async reconcileOpenCalls(): Promise<void> {
    const listed = await asteriskQuery("core show channels concise");
    if (listed === null) {
      console.warn("call recovery skipped: Asterisk channel query failed");
      return;
    }
    const open = this.db.select().from(calls).where(isNull(calls.endedAt)).all();
    if (open.length === 0) return;

  const hasLine = listedHasLineChannel(listed);
    if (hasLine === false) {
      for (const call of open) {
        console.warn(`closing orphan call ${call.id}: no line channels in Asterisk`);
        this.liveChannels.delete(call.id);
        this.finishCall(call.id, call.disposition ?? "no_answer");
      }
      this.publish();
      return;
    }

    if (this.trunkMode() === "infinix") {
      const result = matchOpenCallChannels(listed, open, this.trunkMode());
      for (const [id, channel] of result.matched) this.liveChannels.set(id, channel);
      for (const id of result.orphaned) {
        const call = open.find((item) => item.id === id);
        if (!call) continue;
        console.warn(`closing orphan call ${id}: no matching line channel in Asterisk`);
        this.liveChannels.delete(id);
        this.finishCall(id, call.disposition ?? undefined);
      }
      if (result.ambiguous.length) {
        console.error(`call recovery left ambiguous calls open: ${result.ambiguous.join(", ")}`);
      }
    } else {
      for (const call of open) {
        if (this.callGoneFromPbx(call, listed) !== true) continue;
        console.warn(`closing orphan call ${call.id}: no matching line channel in Asterisk`);
        this.liveChannels.delete(call.id);
        this.finishCall(call.id, call.disposition ?? "no_answer");
      }
    }
    this.publish();
  }

  canHear(token: string | null, callUuid: string): boolean {
    const user = this.userFromToken(token);
    const callId = callIdFromUuid(callUuid);
    if (!user || !callId) return false;
    const call = this.db.select().from(calls).where(eq(calls.id, callId)).get();
    if (!call || call.endedAt) return false;
    if (user.role === "admin") return true;
    return call.agentId === user.id || call.agentId === null;
  }

  private noteInbound(slotRaw: string | undefined, callerRaw: string | undefined): number | null {
    const slot = Number(slotRaw);
    if (!Number.isInteger(slot) || slot < 1 || slot > 10) return null;
    const channel = this.board.find((item) => item.slot === slot);
    if (!channel || channel.state !== "idle") return null;
    const digits = inboundCallerDigits(callerRaw);
    const parsed = parseNumber(digits);
    const remote = digits ? (parsed.kind === "invalid" ? digits : parsed.stored) : "";
    const owner = this.db
      .select()
      .from(users)
      .all()
      .find((person) => person.role === "agent" && person.simSlot === slot);
    const call = this.db
      .insert(calls)
      .values({
        agentId: owner?.id ?? null,
        direction: "inbound",
        simSlot: slot,
        simNumber: channel.e164,
        remoteNumber: remote,
        customerId: findCustomerByCaller(this.db.select().from(customers).all(), remote)?.id ?? null,
        startedAt: new Date().toISOString(),
        callStatus: "in_progress",
        note: "",
      })
      .returning()
      .get()!;
    this.board = reduceBoard(this.board, {
      type: "ringing",
      slot,
      remoteNumber: remote,
      direction: "inbound",
      callId: call.id,
    });
    this.publish();
    return call.id;
  }

  private async answerInbound(user: UserRow, call: { id: number; direction: string; endedAt: string | null; simSlot: number | null; agentId: number | null }): Promise<void> {
    if (call.direction !== "inbound" || call.endedAt) throw new HttpError(409, "invalid", "That call is not ringing.");
    if (!this.ami || this.amiState !== "up") throw new HttpError(503, "asterisk_unavailable", "The PBX is not reachable. Start Asterisk and try again.");
    const channel = this.liveChannels.get(call.id) || (await findInfinixChannel());
    if (!channel) throw new HttpError(409, "invalid", "The phone is no longer ringing.");
    await this.ami.action({
      Action: "Redirect",
      Channel: channel,
      Context: "line-call",
      Exten: audioExten(call.id),
      Priority: "1",
    });
    if (call.simSlot) {
      this.board = reduceBoard(this.board, {
        type: "answered",
        slot: call.simSlot,
        agentName: user.displayName,
        agentUsername: user.sipUsername,
      });
    }
    if (!call.agentId) this.db.update(calls).set({ agentId: user.id }).where(eq(calls.id, call.id)).run();
    this.recordCallAnswered(call.id, channel, "agent_answer");
    this.publish();
  }

  private noteLineAnswered(): void {
    const slot = this.board.find(
      (channel) =>
        channel.callId &&
        (channel.state === "ringing" || channel.state === "busy") &&
        channel.direction === "outbound",
    );
    if (!slot?.callId) return;
    this.recordCallAnswered(slot.callId, undefined, "dial_answer");
  }

  private noteAgentAnswer(username: string | null): void {
    if (!username || isHandsetEndpoint(username)) return;
    const agent = this.db.select().from(users).where(eq(users.sipUsername, username)).get();
    const slot = this.board.find((channel) => channel.state === "ringing" && channel.callId);
    if (!agent || !slot) return;
    this.board = reduceBoard(this.board, {
      type: "answered",
      slot: slot.slot,
      agentName: agent.displayName,
      agentUsername: agent.sipUsername,
    });
    if (slot.callId) this.db.update(calls).set({ agentId: agent.id }).where(eq(calls.id, slot.callId)).run();
    this.publish();
  }

  private async queueAddAll(): Promise<void> {
    for (const agent of this.db.select().from(users).all()) {
      if (agent.role !== "agent") continue;
      await this.queueAdd(agent);
    }
  }

  private async queueAdd(agent: UserRow): Promise<void> {
    if (!this.ami || this.amiState !== "up") return;
    await this.ami
      .action({
        Action: "QueueAdd",
        Queue: "brand",
        Interface: `PJSIP/${agent.sipUsername}`,
        MemberName: agent.displayName,
        Penalty: "0",
      })
      .catch(() => undefined);
  }

  private async reloadPjsip(): Promise<void> {
    if (this.ami && this.amiState === "up") {
      await this.ami.action({ Action: "Command", Command: "pjsip reload" }).catch(() => undefined);
    }
    await asteriskCli("pjsip reload");
  }
}

function dialedNumbers(e164: string): string[] {
  const parsed = parseNumber(e164);
  if (parsed.kind !== "pakistani") return [];
  return [...new Set([parsed.gateway, parsed.stored.replace(/\D/g, "")].filter((value) => /^\d{6,15}$/.test(value)))];
}

function publicCustomer(row: { id: number; name: string; mobile: string; city: string; orderRef: string; notes: string }) {
  return { id: row.id, name: row.name, mobile: row.mobile, city: row.city, orderRef: row.orderRef, notes: row.notes };
}

function sipUser(value: string | undefined): string | null {
  if (!value) return null;
  const match = value.match(/PJSIP\/([A-Za-z0-9]+)/) || value.match(/^([A-Za-z0-9]+)$/);
  return match?.[1] ?? null;
}

function asteriskCommand(command: string): { cmd: string; args: string[] } {
  const onHost = process.env.ASTERISK_DOCKER === "0";
  return onHost
    ? { cmd: "sudo", args: ["asterisk", "-rx", command] }
    : { cmd: "docker", args: ["exec", "agent-line-asterisk", "asterisk", "-rx", command] };
}

export async function asteriskCli(command: string): Promise<void> {
  await asteriskText(command);
}

async function findInfinixChannel(): Promise<string | undefined> {
  const listed = await asteriskText("core show channels concise");
  for (const line of listed.split("\n")) {
    const name = line.split("!")[0]?.trim();
    if (name?.startsWith("PJSIP/infinix")) return name;
  }
  return undefined;
}

function asteriskText(command: string): Promise<string> {
  const { cmd, args } = asteriskCommand(command);
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 8000 }, (error, stdout) => resolve(error ? "" : stdout));
  });
}

const globalRuntime = globalThis as unknown as { agentLine?: Runtime };

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function asteriskQuery(command: string): Promise<string | null> {
  const { cmd, args } = asteriskCommand(command);
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 8000 }, (error, stdout) => resolve(error ? null : stdout));
  });
}

export function getRuntime(): Runtime {
  const current = globalRuntime.agentLine;
  if (!current || current.version !== RUNTIME_VERSION) {
    current?.ami?.stop();
    stopCallAudio();
    const next = new Runtime();
    globalRuntime.agentLine = next;
    return next;
  }
  return current;
}
