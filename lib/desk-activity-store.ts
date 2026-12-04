import { and, eq, isNull } from "drizzle-orm";
import { businessTimeZone } from "./business-timezone";
import {
  applyServerHeartbeat,
  HEARTBEAT_GAP_MS,
  presenceFromClient,
  staleClose,
  spanSeconds,
  type DeskTimerSnapshot,
  type SegmentType,
} from "./desk-activity";
import { activeSecondsInRange, buildDeskReport, type DeskLiveRow, type DeskReportPayload } from "./desk-report";
import type { AppDb } from "./db";
import { resolveReportRange, type ReportRangeKey } from "./report-ranges";
import {
  callOutcomeHistory,
  callRecordings,
  calls,
  deskActivitySegments,
  deskSessions,
  settings,
  users,
  type DeskActivitySegmentRow,
  type DeskSessionRow,
} from "./schema";

export type { DeskLiveRow } from "./desk-report";

export class DeskActivityStore {
  constructor(private db: AppDb) {}

  sweep(now: Date): void {
    const open = this.db.select().from(deskSessions).where(isNull(deskSessions.logoutAt)).all();
    const at = now.getTime();
    for (const session of open) {
      const decision = staleClose({
        lastHeartbeatAt: Date.parse(session.lastHeartbeatAt),
        pendingCloseAt: session.pendingCloseAt ? Date.parse(session.pendingCloseAt) : null,
        now: at,
      });
      if (decision) this.closeSession(session.id, decision.closeAt, decision.reason);
    }
  }

  current(userId: number, now: Date): DeskTimerSnapshot | null {
    this.sweep(now);
    const session = this.openSession(userId);
    if (!session) return null;
    return this.snapshot(session.id, this.userOnCall(userId), now);
  }

  heartbeat(userId: number, input: { presence?: unknown; onCall?: unknown }, now: Date): DeskTimerSnapshot {
    const pending = this.openSession(userId);
    if (pending?.pendingCloseAt && now.getTime() - Date.parse(pending.lastHeartbeatAt) <= HEARTBEAT_GAP_MS) {
      this.db.update(deskSessions).set({ pendingCloseAt: null }).where(eq(deskSessions.id, pending.id)).run();
    }
    this.sweep(now);
    const serverOnCall = this.userOnCall(userId);
    const presence = presenceFromClient(input, serverOnCall);
    let session = this.openSession(userId);
    if (!session) {
      session = this.createSession(userId, presence, now);
      return this.snapshot(session.id, serverOnCall, now);
    }
    if (session.pendingCloseAt) {
      this.db.update(deskSessions).set({ pendingCloseAt: null }).where(eq(deskSessions.id, session.id)).run();
    }
    const segment = this.openSegment(session.id);
    if (!segment) {
      this.insertSegment(session.id, userId, presence, now);
      this.touch(session.id, now);
      this.cacheTotals(session.id);
      return this.snapshot(session.id, serverOnCall, now);
    }
    const decision = applyServerHeartbeat({
      segment: {
        type: segment.segmentType === "idle" ? "idle" : "active",
        startedAt: Date.parse(segment.startedAt),
        endedAt: null,
        lastHeartbeatAt: Date.parse(segment.lastHeartbeatAt),
      },
      now: now.getTime(),
      presence,
    });
    if (decision.action === "gap") {
      this.closeSession(session.id, decision.closeSessionAt, "heartbeat_gap");
      const created = this.createSession(userId, presence, now);
      return this.snapshot(created.id, serverOnCall, now);
    }
    if (decision.action === "transition") {
      this.finishSegment(segment.id, decision.closed.endedAt);
      this.insertSegment(session.id, userId, decision.segment.type, now);
    } else {
      this.db
        .update(deskActivitySegments)
        .set({ lastHeartbeatAt: now.toISOString() })
        .where(eq(deskActivitySegments.id, segment.id))
        .run();
    }
    this.touch(session.id, now);
    this.cacheTotals(session.id);
    return this.snapshot(session.id, serverOnCall, now);
  }

  disconnect(userId: number, now: Date): void {
    this.sweep(now);
    const session = this.openSession(userId);
    if (!session || session.pendingCloseAt) return;
    this.db
      .update(deskSessions)
      .set({ pendingCloseAt: now.toISOString() })
      .where(eq(deskSessions.id, session.id))
      .run();
  }

  logout(userId: number, now: Date): void {
    this.sweep(now);
    const session = this.openSession(userId);
    if (!session) return;
    this.closeSession(session.id, now.getTime(), "logout");
  }

  /** Close every open desk timer for this user and finish its open segment. */
  closeOpenSessions(userId: number, now: Date, reason: string): void {
    const open = this.db
      .select()
      .from(deskSessions)
      .where(and(eq(deskSessions.userId, userId), isNull(deskSessions.logoutAt)))
      .all();
    for (const session of open) this.closeSession(session.id, now.getTime(), reason);
  }

  report(
    query: { range?: string; from?: string; to?: string; agentId?: number },
    now: Date,
  ): DeskReportPayload {
    this.sweep(now);
    const timeZone = this.timeZone();
    const range = resolveReportRange((query.range ?? "today") as ReportRangeKey, timeZone, now, query.from, query.to);
    return buildDeskReport({
      sessions: this.db.select().from(deskSessions).all().map(sessionRecord),
      segments: this.db.select().from(deskActivitySegments).all().map(segmentRecord),
      calls: this.db.select().from(calls).all(),
      history: this.db.select().from(callOutcomeHistory).all(),
      recordings: this.db.select().from(callRecordings).all().map((row) => ({ callId: row.callId, status: row.status })),
      agentNames: this.agentNames(),
      range,
      now,
      timeZone,
      filterAgentId: query.agentId,
    });
  }

  live(now: Date): { timeZone: string; agents: DeskLiveRow[] } {
    this.sweep(now);
    const timeZone = this.timeZone();
    const today = resolveReportRange("today", timeZone, now);
    const segments = this.db.select().from(deskActivitySegments).all().map(segmentRecord);
    const openSessions = this.db.select().from(deskSessions).where(isNull(deskSessions.logoutAt)).all();
    const openCalls = this.db.select().from(calls).where(isNull(calls.endedAt)).all();
    const agents = this.db
      .select()
      .from(users)
      .all()
      .filter((user) => user.role === "agent")
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
    return {
      timeZone,
      agents: agents.map((agent) => {
        const session = openSessions.find((row) => row.userId === agent.id) ?? null;
        const onCall = openCalls.some((call) => call.agentId === agent.id);
        const segment = session
          ? this.db
              .select()
              .from(deskActivitySegments)
              .where(and(eq(deskActivitySegments.sessionId, session.id), isNull(deskActivitySegments.endedAt)))
              .get()
          : undefined;
        let state: DeskLiveRow["state"] = "offline";
        if (session && onCall) state = "on_call";
        else if (session && segment?.segmentType === "idle") state = "idle";
        else if (session) state = "active";
        return {
          userId: agent.id,
          displayName: agent.displayName,
          online: Boolean(session),
          state,
          todayActiveSeconds: activeSecondsInRange(segments, agent.id, today, now),
          loginAt: session?.loginAt ?? null,
          lastHeartbeatAt: session?.lastHeartbeatAt ?? null,
        };
      }),
    };
  }

  private timeZone(): string {
    const row = this.db.select().from(settings).where(eq(settings.key, "business_timezone")).get();
    return businessTimeZone(row?.value);
  }

  private agentNames(): Map<number, string> {
    return new Map(
      this.db
        .select()
        .from(users)
        .all()
        .filter((user) => user.role === "agent")
        .map((user) => [user.id, user.displayName]),
    );
  }

  private userOnCall(userId: number): boolean {
    return this.db
      .select()
      .from(calls)
      .where(and(eq(calls.agentId, userId), isNull(calls.endedAt)))
      .all()
      .length > 0;
  }

  private openSession(userId: number): DeskSessionRow | undefined {
    return this.db
      .select()
      .from(deskSessions)
      .where(and(eq(deskSessions.userId, userId), isNull(deskSessions.logoutAt)))
      .all()
      .sort((a, b) => b.id - a.id)[0];
  }

  private openSegment(sessionId: number): DeskActivitySegmentRow | undefined {
    return this.db
      .select()
      .from(deskActivitySegments)
      .where(and(eq(deskActivitySegments.sessionId, sessionId), isNull(deskActivitySegments.endedAt)))
      .all()
      .sort((a, b) => b.id - a.id)[0];
  }

  private createSession(userId: number, presence: SegmentType, now: Date): DeskSessionRow {
    const stamp = now.toISOString();
    const session = this.db
      .insert(deskSessions)
      .values({
        userId,
        loginAt: stamp,
        logoutAt: null,
        lastHeartbeatAt: stamp,
        activeSeconds: 0,
        idleSeconds: 0,
        closeReason: null,
        pendingCloseAt: null,
      })
      .returning()
      .get();
    if (!session) throw new Error("Desk session could not be saved.");
    this.insertSegment(session.id, userId, presence, now);
    return session;
  }

  private insertSegment(sessionId: number, userId: number, type: SegmentType, now: Date): void {
    const stamp = now.toISOString();
    this.db
      .insert(deskActivitySegments)
      .values({
        sessionId,
        userId,
        startedAt: stamp,
        endedAt: null,
        segmentType: type,
        lastHeartbeatAt: stamp,
      })
      .run();
  }

  private finishSegment(segmentId: number, endedAtMs: number): void {
    this.db
      .update(deskActivitySegments)
      .set({ endedAt: new Date(endedAtMs).toISOString(), lastHeartbeatAt: new Date(endedAtMs).toISOString() })
      .where(eq(deskActivitySegments.id, segmentId))
      .run();
  }

  private touch(sessionId: number, now: Date): void {
    this.db
      .update(deskSessions)
      .set({ lastHeartbeatAt: now.toISOString(), pendingCloseAt: null })
      .where(eq(deskSessions.id, sessionId))
      .run();
  }

  private cacheTotals(sessionId: number): void {
    const segments = this.db.select().from(deskActivitySegments).where(eq(deskActivitySegments.sessionId, sessionId)).all();
    let active = 0;
    let idle = 0;
    for (const segment of segments) {
      const start = Date.parse(segment.startedAt);
      const end = segment.endedAt ? Date.parse(segment.endedAt) : Date.parse(segment.lastHeartbeatAt);
      const seconds = spanSeconds(start, end);
      if (segment.segmentType === "idle") idle += seconds;
      else active += seconds;
    }
    this.db
      .update(deskSessions)
      .set({ activeSeconds: active, idleSeconds: idle })
      .where(eq(deskSessions.id, sessionId))
      .run();
  }

  private closeSession(sessionId: number, closeAtMs: number, reason: string): void {
    const session = this.db.select().from(deskSessions).where(eq(deskSessions.id, sessionId)).get();
    if (!session || session.logoutAt) return;
    const segment = this.openSegment(sessionId);
    if (segment) {
      const end = Math.max(Date.parse(segment.startedAt), closeAtMs);
      this.finishSegment(segment.id, end);
    }
    const segments = this.db.select().from(deskActivitySegments).where(eq(deskActivitySegments.sessionId, sessionId)).all();
    let active = 0;
    let idle = 0;
    for (const row of segments) {
      if (!row.endedAt) continue;
      const seconds = spanSeconds(Date.parse(row.startedAt), Date.parse(row.endedAt));
      if (row.segmentType === "idle") idle += seconds;
      else active += seconds;
    }
    const loginMs = Date.parse(session.loginAt);
    this.db
      .update(deskSessions)
      .set({
        logoutAt: new Date(Math.max(loginMs, closeAtMs)).toISOString(),
        activeSeconds: active,
        idleSeconds: idle,
        closeReason: reason,
        pendingCloseAt: null,
      })
      .where(eq(deskSessions.id, sessionId))
      .run();
  }

  private snapshot(sessionId: number, onCall: boolean, now: Date): DeskTimerSnapshot {
    const session = this.db.select().from(deskSessions).where(eq(deskSessions.id, sessionId)).get();
    if (!session) throw new Error("Desk session is missing.");
    const segments = this.db.select().from(deskActivitySegments).where(eq(deskActivitySegments.sessionId, sessionId)).all();
    const open = segments.filter((segment) => !segment.endedAt).sort((a, b) => b.id - a.id)[0];
    let closedActive = 0;
    let closedIdle = 0;
    for (const segment of segments) {
      if (!segment.endedAt) continue;
      const seconds = spanSeconds(Date.parse(segment.startedAt), Date.parse(segment.endedAt));
      if (segment.segmentType === "idle") closedIdle += seconds;
      else closedActive += seconds;
    }
    const presence: SegmentType = open?.segmentType === "idle" && !onCall ? "idle" : "active";
    const anchor = open ?? segments[segments.length - 1];
    return {
      sessionId: session.id,
      loginAt: session.loginAt,
      presence,
      onCall,
      closedActiveSeconds: closedActive,
      closedIdleSeconds: closedIdle,
      segmentStartedAt: anchor?.startedAt ?? session.loginAt,
      lastHeartbeatAt: session.lastHeartbeatAt,
      serverNow: now.toISOString(),
    };
  }
}

function sessionRecord(row: DeskSessionRow) {
  return {
    id: row.id,
    userId: row.userId,
    loginAt: row.loginAt,
    logoutAt: row.logoutAt,
    lastHeartbeatAt: row.lastHeartbeatAt,
    closeReason: row.closeReason,
  };
}

function segmentRecord(row: DeskActivitySegmentRow) {
  return {
    sessionId: row.sessionId,
    userId: row.userId,
    type: (row.segmentType === "idle" ? "idle" : "active") as SegmentType,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    lastHeartbeatAt: row.lastHeartbeatAt,
  };
}
