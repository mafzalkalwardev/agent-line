import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { eq, isNull } from "drizzle-orm";
import { AmiClient, type AmiFrame } from "./ami";
import { writeAsteriskGenerated } from "./asterisk-files";
import { hashPassword, readSession, signSession, sipPassword, verifyPassword } from "./auth";
import { initialBoard, reduceBoard, toHuntChannels, type BoardChannel } from "./board";
import { findCustomerByCaller } from "./customers";
import { getDb, type AppDb } from "./db";
import { gatewayConfig, loadLocalEnv } from "./env";
import { parseNumber } from "./numbers";
import { planOutbound, simulateExtension, type TrunkMode } from "./outbound";
import { calls, customers, settings, sims, users, type UserRow } from "./schema";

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

export interface PublicUser {
  id: number;
  username: string;
  displayName: string;
  role: string;
}

type Listener = (payload: unknown) => void;

export class Runtime {
  readonly db: AppDb;
  board: BoardChannel[];
  listeners = new Set<Listener>();
  ami: AmiClient | null = null;
  amiState: "down" | "up" = "down";

  constructor(db?: AppDb) {
    loadLocalEnv();
    this.db = db ?? getDb();
    this.seed();
    this.board = this.loadBoard();
    this.connectAmi();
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
      const demoPassword = process.env.DEMO_AGENT_PASSWORD;
      if (demoPassword) {
        this.insertUser({ username: "agent1", displayName: "Agent 1", password: demoPassword, role: "agent" });
        this.insertUser({ username: "agent2", displayName: "Agent 2", password: demoPassword, role: "agent" });
      }
    }
    if (this.db.select().from(sims).all().length === 0) {
      for (let slot = 1; slot <= 10; slot += 1) {
        this.db
          .insert(sims)
          .values({
            slot,
            e164: `+9230000000${String(slot).padStart(2, "0")}`,
            dialPrefix: `${slot}*`,
            isPrimary: slot === 1,
          })
          .run();
      }
    }
    const mode = this.db.select().from(settings).where(eq(settings.key, "trunk_mode")).get();
    if (!mode) this.db.insert(settings).values({ key: "trunk_mode", value: "simulate" }).run();
    this.syncAsteriskFiles();
  }

  snapshot() {
    return {
      channels: this.board,
      ami: this.amiState,
      trunkMode: this.trunkMode(),
      now: new Date().toISOString(),
    };
  }

  publish(): void {
    const payload = this.snapshot();
    for (const listener of this.listeners) listener(payload);
  }

  trunkMode(): TrunkMode {
    const row = this.db.select().from(settings).where(eq(settings.key, "trunk_mode")).get();
    return row?.value === "gateway" ? "gateway" : "simulate";
  }

  userFromToken(token: string | null): UserRow | null {
    const secret = process.env.SESSION_SECRET;
    if (!token || !secret) return null;
    const id = readSession(token, secret);
    if (!id) return null;
    return this.db.select().from(users).where(eq(users.id, id)).get() ?? null;
  }

  login(username: string, password: string): { user: PublicUser; token: string } {
    const secret = process.env.SESSION_SECRET;
    if (!secret) throw new HttpError(500, "config", "Set SESSION_SECRET in the environment.");
    const user = this.db.select().from(users).where(eq(users.username, username)).get();
    if (!user || !verifyPassword(password, user.passwordHash)) {
      throw new HttpError(401, "unauthorized", "That username or password is wrong.");
    }
    return { user: publicUser(user), token: signSession(user.id, secret) };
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

  listCalls(customerId?: number) {
    const rows = this.db.select().from(calls).all().sort((a, b) => b.id - a.id);
    return rows
      .filter((row) => (customerId ? row.customerId === customerId : true))
      .slice(0, 200)
      .map((row) => this.hydrateCall(row));
  }

  async placeCall(user: UserRow, input: { number?: string; customerId?: number; confirmInternational?: boolean }) {
    if (user.role !== "agent" && user.role !== "admin") throw new HttpError(403, "forbidden", "Only an agent can place a call.");
    const customer = input.customerId
      ? this.db.select().from(customers).where(eq(customers.id, input.customerId)).get()
      : undefined;
    const raw = input.number || customer?.mobile || "";
    const plan = planOutbound({
      rawNumber: raw,
      confirmInternational: Boolean(input.confirmInternational),
      channels: toHuntChannels(this.board),
      mode: this.trunkMode(),
    });
    if (!plan.ok) {
      const status = plan.reason === "lines_full" ? 409 : plan.reason === "confirm_international" ? 428 : 400;
      throw new HttpError(status, plan.reason, plan.message);
    }
    this.board = reduceBoard(this.board, {
      type: "answered",
      slot: plan.sim.slot,
      agentName: user.displayName,
      agentUsername: user.sipUsername,
    });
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
        note: "",
      })
      .returning()
      .get()!;
    this.board = this.board.map((channel) => (channel.slot === plan.sim.slot ? { ...channel, callId: call.id, remoteNumber: plan.parsed.stored, direction: "outbound" } : channel));
    try {
      await this.originate(
        {
          Channel: `PJSIP/${user.sipUsername}`,
          Context: "click-to-call",
          Exten: "s",
          Priority: "1",
          Async: "true",
          Timeout: "30000",
          ...(plan.dial.callerId ? { CallerID: plan.dial.callerId } : {}),
        },
        {
          DIALTARGET: plan.dial.target,
          SIM_SLOT: String(plan.sim.slot),
          SIM_NUMBER: plan.sim.e164,
          SIM_CALLERID: plan.dial.callerId,
        },
        plan.sim.slot,
        call.id,
      );
    } catch (error) {
      this.finishCall(call.id, "no_answer");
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
      this.finishCall(call.id, "no_answer");
      throw error;
    }
    this.publish();
    return { call: this.hydrateCall(call), sim: { slot, e164: channel.e164 } };
  }

  updateCall(user: UserRow, id: number, patch: { note?: string; disposition?: string; end?: boolean; customerId?: number }) {
    const call = this.db.select().from(calls).where(eq(calls.id, id)).get();
    if (!call) throw new HttpError(404, "not_found", "That call does not exist.");
    if (user.role !== "admin" && call.agentId && call.agentId !== user.id) {
      throw new HttpError(403, "forbidden", "This call belongs to another agent.");
    }
    if (patch.disposition && !DISPOSITIONS.has(patch.disposition)) {
      throw new HttpError(400, "invalid", "Disposition must be answered, no answer, callback, or order confirmed.");
    }
    if (patch.end) this.finishCall(id, patch.disposition ?? call.disposition ?? undefined, patch.note, patch.customerId);
    else {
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
    this.publish();
    return this.board;
  }

  saveTrunkMode(mode: string): TrunkMode {
    if (mode !== "simulate" && mode !== "gateway") {
      throw new HttpError(400, "invalid", "Trunk mode is simulate or gateway.");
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

  createAgent(input: { username: string; displayName: string; password: string }) {
    if (!/^[a-z][a-z0-9]{1,30}$/.test(input.username)) {
      throw new HttpError(400, "invalid", "Username must start with a letter and use lowercase letters or digits.");
    }
    if (input.password.length < 8) throw new HttpError(400, "invalid", "Use a password of at least 8 characters.");
    const row = this.insertUser({ ...input, role: "agent" });
    this.syncAsteriskFiles();
    void this.queueAdd(row);
    void this.reloadPjsip();
    return publicUser(row);
  }

  deleteAgent(id: number) {
    const user = this.db.select().from(users).where(eq(users.id, id)).get();
    if (!user || user.role !== "agent") throw new HttpError(404, "not_found", "That agent does not exist.");
    this.db.delete(users).where(eq(users.id, id)).run();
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
    };
  }

  health() {
    return {
      ok: true,
      ami: this.amiState,
      trunkMode: this.trunkMode(),
      sessionConfigured: Boolean(process.env.SESSION_SECRET),
      gatewayConfigured: Boolean(process.env.GATEWAY_HOST),
      adminReady: this.db.select().from(users).all().some((user) => user.role === "admin"),
    };
  }

  private insertUser(input: { username: string; displayName: string; password: string; role: string }): UserRow {
    return this.db
      .insert(users)
      .values({
        username: input.username,
        displayName: input.displayName,
        passwordHash: hashPassword(input.password),
        role: input.role,
        sipUsername: input.username,
        sipPassword: sipPassword(),
      })
      .returning()
      .get()!;
  }

  private loadBoard(): BoardChannel[] {
    let board = reduceBoard(initialBoard(), { type: "sims", sims: this.db.select().from(sims).all() });
    const open = this.db.select().from(calls).where(isNull(calls.endedAt)).all();
    for (const call of open) {
      if (!call.simSlot) continue;
      board = reduceBoard(board, {
        type: "ringing",
        slot: call.simSlot,
        remoteNumber: call.remoteNumber,
        direction: call.direction === "outbound" ? "outbound" : "inbound",
        callId: call.id,
      });
      if (!call.agentId) continue;
      const agent = this.db.select().from(users).where(eq(users.id, call.agentId)).get();
      if (!agent) continue;
      board = reduceBoard(board, {
        type: "answered",
        slot: call.simSlot,
        agentName: agent.displayName,
        agentUsername: agent.sipUsername,
      });
    }
    return board;
  }

  private hydrateCall(call: { id: number; agentId: number | null; customerId: number | null; direction: string; simSlot: number | null; simNumber: string; remoteNumber: string; startedAt: string; endedAt: string | null; disposition: string | null; note: string }) {
    const agent = call.agentId ? this.db.select().from(users).where(eq(users.id, call.agentId)).get() : undefined;
    const customer = call.customerId ? this.db.select().from(customers).where(eq(customers.id, call.customerId)).get() : undefined;
    return {
      id: call.id,
      direction: call.direction,
      simSlot: call.simSlot,
      simNumber: call.simNumber,
      remoteNumber: call.remoteNumber,
      startedAt: call.startedAt,
      endedAt: call.endedAt,
      disposition: call.disposition,
      note: call.note,
      agent: agent ? publicUser(agent) : null,
      customer: customer ? publicCustomer(customer) : null,
    };
  }

  private finishCall(id: number, disposition?: string, note?: string, customerId?: number): void {
    const call = this.db.select().from(calls).where(eq(calls.id, id)).get();
    if (!call) return;
    this.db
      .update(calls)
      .set({
        endedAt: call.endedAt ?? new Date().toISOString(),
        disposition: disposition ?? call.disposition,
        note: note ?? call.note,
        customerId: customerId ?? call.customerId,
      })
      .where(eq(calls.id, id))
      .run();
    if (call.simSlot) this.board = reduceBoard(this.board, { type: "idle", slot: call.simSlot });
    this.publish();
  }

  private syncAsteriskFiles(): void {
    const agents = this.db
      .select()
      .from(users)
      .all()
      .filter((user) => user.role === "agent")
      .map((user) => ({ sipUsername: user.sipUsername, sipPassword: user.sipPassword }));
    writeAsteriskGenerated(process.cwd(), agents, gatewayConfig());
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
      this.publish();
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
    const response = await this.ami.action({ Action: "Originate", ...fields }, variables);
    this.pending.set(response.ActionID, { slot, callId });
  }

  private pending = new Map<string, { slot: number; callId: number }>();

  private onAmi(frame: AmiFrame): void {
    if (frame.Event === "OriginateResponse" && frame.ActionID) {
      const pending = this.pending.get(frame.ActionID);
      this.pending.delete(frame.ActionID);
      if (pending && frame.Response === "Failure") this.finishCall(pending.callId, "no_answer");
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
    if (frame.Event === "Hangup") {
      const username = sipUser(frame.Channel);
      if (username) {
        const slot = this.board.find((channel) => channel.state === "busy" && channel.agentUsername === username);
        if (slot?.callId) this.finishCall(slot.callId);
        return;
      }
      const caller = frame.CallerIDNum ? parseNumber(frame.CallerIDNum).stored : "";
      const ringing = this.board.find((channel) => channel.state === "ringing" && caller && channel.remoteNumber === caller);
      if (ringing?.callId) this.finishCall(ringing.callId, "no_answer");
    }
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
    await asteriskCli("module reload res_pjsip.so");
  }
}

function publicUser(user: UserRow): PublicUser {
  return { id: user.id, username: user.username, displayName: user.displayName, role: user.role };
}

function publicCustomer(row: { id: number; name: string; mobile: string; city: string; orderRef: string; notes: string }) {
  return { id: row.id, name: row.name, mobile: row.mobile, city: row.city, orderRef: row.orderRef, notes: row.notes };
}

function sipUser(value: string | undefined): string | null {
  if (!value) return null;
  const match = value.match(/PJSIP\/([A-Za-z0-9]+)/) || value.match(/^([A-Za-z0-9]+)$/);
  return match?.[1] ?? null;
}

export async function asteriskCli(command: string): Promise<void> {
  await new Promise<void>((resolve) => {
    execFile("docker", ["exec", "agent-line-asterisk", "asterisk", "-rx", command], { timeout: 8000 }, () => resolve());
  });
}

const globalRuntime = globalThis as unknown as { agentLine?: Runtime };

export function getRuntime(): Runtime {
  if (!globalRuntime.agentLine) globalRuntime.agentLine = new Runtime();
  return globalRuntime.agentLine;
}
