import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { DeskActivityStore } from "./desk-activity-store";
import { openDatabase } from "./db";
import { callOutcomeHistory, callRecordings, calls, deskSessions, users } from "./schema";

function tempDb() {
  const file = path.join(os.tmpdir(), `agent-line-desk-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
  return openDatabase(file);
}

function agent(db: ReturnType<typeof openDatabase>, username: string) {
  return db
    .insert(users)
    .values({
      username,
      displayName: username,
      passwordHash: "x",
      role: "agent",
      sipUsername: username,
      sipPassword: "x",
      simSlot: null,
    })
    .returning()
    .get()!;
}

describe("desk activity store", () => {
  it("resumes the same session after a refresh and closes a tab that does not come back", () => {
    const db = tempDb();
    const store = new DeskActivityStore(db);
    const ali = agent(db, "ali");
    const t0 = new Date("2026-12-03T06:00:00.000Z");

    const first = store.heartbeat(ali.id, { presence: "active" }, t0);
    store.disconnect(ali.id, new Date(t0.getTime() + 10_000));
    const resumed = store.heartbeat(ali.id, { presence: "active" }, new Date(t0.getTime() + 12_000));
    expect(resumed.sessionId).toBe(first.sessionId);
    expect(db.select().from(deskSessions).where(eq(deskSessions.id, first.sessionId)).get()?.pendingCloseAt).toBeNull();

    store.disconnect(ali.id, new Date(t0.getTime() + 13_000));
    const afterLateBeacon = store.heartbeat(ali.id, { presence: "active" }, new Date(t0.getTime() + 20_000));
    expect(afterLateBeacon.sessionId).toBe(first.sessionId);

    store.disconnect(ali.id, new Date(t0.getTime() + 20_000));
    store.sweep(new Date(t0.getTime() + 65_000));
    const closed = db.select().from(deskSessions).where(eq(deskSessions.id, first.sessionId)).get();
    expect(closed?.closeReason).toBe("tab_closed");
    expect(closed?.logoutAt).toBe(new Date(t0.getTime() + 20_000).toISOString());
    expect(closed?.activeSeconds).toBe(20);
  });

  it("closes at the last heartbeat when heartbeats stop for more than two minutes", () => {
    const db = tempDb();
    const store = new DeskActivityStore(db);
    const ali = agent(db, "ali");
    const t0 = new Date("2026-12-03T06:00:00.000Z");
    const claimed = { presence: "active", activeSeconds: 9999 };
    store.heartbeat(ali.id, claimed, t0);
    const beat = new Date(t0.getTime() + 15_000);
    store.heartbeat(ali.id, claimed, beat);
    store.sweep(new Date(beat.getTime() + 120_001));
    const session = db.select().from(deskSessions).all()[0];
    expect(session?.closeReason).toBe("heartbeat_gap");
    expect(session?.logoutAt).toBe(beat.toISOString());
    expect(session?.activeSeconds).toBe(15);
    expect(session?.activeSeconds).not.toBe(9999);

    const next = store.heartbeat(ali.id, { presence: "active" }, new Date(beat.getTime() + 130_000));
    expect(next.sessionId).not.toBe(session?.id);
  });

  it("pauses on idle, keeps an open call active, and logs out on the server clock", () => {
    const db = tempDb();
    const store = new DeskActivityStore(db);
    const ali = agent(db, "ali");
    const t0 = new Date("2026-12-03T08:00:00.000Z");
    store.heartbeat(ali.id, { presence: "active" }, t0);
    const idle = store.heartbeat(ali.id, { presence: "idle" }, new Date(t0.getTime() + 60_000));
    expect(idle.presence).toBe("idle");
    expect(idle.closedActiveSeconds).toBe(60);
    const later = store.heartbeat(ali.id, { presence: "idle" }, new Date(t0.getTime() + 75_000));
    expect(later.closedActiveSeconds).toBe(60);
    expect(later.closedIdleSeconds).toBe(0);

    db.insert(calls)
      .values({
        agentId: ali.id,
        direction: "outbound",
        simSlot: 1,
        simNumber: "+923001234567",
        remoteNumber: "+923009876543",
        startedAt: new Date(t0.getTime() + 80_000).toISOString(),
        note: "",
        outcomeNote: "",
        callStatus: "in_progress",
      })
      .run();
    const onCall = store.heartbeat(ali.id, { presence: "idle", onCall: false }, new Date(t0.getTime() + 90_000));
    expect(onCall.presence).toBe("active");
    expect(onCall.onCall).toBe(true);

    db.update(calls).set({ endedAt: new Date(t0.getTime() + 95_000).toISOString(), callStatus: "answered", answeredAt: new Date(t0.getTime() + 80_000).toISOString(), talkSecondsVerified: true }).where(eq(calls.agentId, ali.id)).run();
    store.logout(ali.id, new Date(t0.getTime() + 100_000));
    const session = db.select().from(deskSessions).all()[0];
    expect(session?.closeReason).toBe("logout");
    expect(session?.logoutAt).toBe(new Date(t0.getTime() + 100_000).toISOString());
    expect((session?.activeSeconds ?? 0) + (session?.idleSeconds ?? 0)).toBe(100);
  });

  it("aggregates the saved session with calls, history, and recordings", () => {
    const db = tempDb();
    const store = new DeskActivityStore(db);
    const ali = agent(db, "Ali");
    const t0 = new Date("2026-12-03T06:00:00.000Z");
    store.heartbeat(ali.id, { presence: "active" }, t0);
    store.logout(ali.id, new Date(t0.getTime() + 120_000));
    const call = db
      .insert(calls)
      .values({
        agentId: ali.id,
        direction: "outbound",
        simNumber: "+923001234567",
        remoteNumber: "+923009876543",
        startedAt: "2026-12-03T06:01:00.000Z",
        answeredAt: "2026-12-03T06:01:00.000Z",
        endedAt: "2026-12-03T06:02:00.000Z",
        talkSecondsVerified: true,
        callStatus: "answered",
        disposition: "answered",
        outcome: null,
        outcomeNote: "",
        note: "",
      })
      .returning()
      .get()!;
    db.insert(callOutcomeHistory)
      .values({ callId: call.id, userId: ali.id, outcome: "confirmed", note: "", createdAt: "2026-12-03T06:02:30.000Z" })
      .run();
    db.insert(callRecordings)
      .values({ callId: call.id, filePath: "data/recordings/one.wav", status: "ready" })
      .run();

    const report = store.report({ range: "all_time" }, new Date("2026-12-03T12:00:00.000Z"));
    expect(report.agents[0]).toMatchObject({
      agentName: "Ali",
      activeSeconds: 120,
      callsMade: 1,
      answered: 1,
      talkSeconds: 60,
      outcomeConfirmed: 1,
      recordings: 1,
    });
    const live = store.live(new Date("2026-12-03T12:00:00.000Z"));
    expect(live.agents[0]).toMatchObject({ displayName: "Ali", online: false, state: "offline" });
  });
});
