import { describe, expect, it } from "vitest";
import {
  applyServerHeartbeat,
  confirmedEnd,
  HEARTBEAT_GAP_MS,
  IDLE_AFTER_MS,
  presenceFromClient,
  presenceFromSignals,
  spanSeconds,
  staleClose,
} from "./desk-activity";

const start = Date.parse("2026-12-03T06:00:00.000Z");

describe("desk activity segments", () => {
  it("counts time between server heartbeats and ignores any client total", () => {
    const extended = applyServerHeartbeat({
      segment: { type: "active", startedAt: start, endedAt: null, lastHeartbeatAt: start },
      now: start + 15_000,
      presence: "active",
    });
    expect(extended.action).toBe("extend");
    if (extended.action !== "extend") return;
    expect(spanSeconds(extended.segment.startedAt, extended.segment.lastHeartbeatAt)).toBe(15);

    const idle = applyServerHeartbeat({
      segment: extended.segment,
      now: start + 45_000,
      presence: "idle",
    });
    expect(idle.action).toBe("transition");
    if (idle.action !== "transition") return;
    expect(spanSeconds(idle.closed.startedAt, idle.closed.endedAt)).toBe(45);
    expect(idle.segment.type).toBe("idle");
    expect(idle.segment.startedAt).toBe(start + 45_000);

    const stillIdle = applyServerHeartbeat({
      segment: idle.segment,
      now: start + 60_000,
      presence: "idle",
    });
    expect(stillIdle.action).toBe("extend");
    if (stillIdle.action !== "extend") return;
    expect(spanSeconds(stillIdle.segment.startedAt, stillIdle.segment.lastHeartbeatAt)).toBe(15);
  });

  it("does not accept a client-supplied presence while a call is open", () => {
    expect(presenceFromClient({ presence: "idle", onCall: false }, true)).toBe("active");
    expect(presenceFromClient({ presence: "idle", onCall: true }, false)).toBe("active");
    expect(presenceFromClient({ presence: "idle", onCall: false }, false)).toBe("idle");
    expect(presenceFromClient({ presence: "active" }, false)).toBe("active");
  });
});

describe("desk idle timeout", () => {
  it("stays active until a full minute without input, and a call keeps the desk active", () => {
    expect(presenceFromSignals({ lastInputAt: start, now: start + IDLE_AFTER_MS - 1, onCall: false })).toBe("active");
    expect(presenceFromSignals({ lastInputAt: start, now: start + IDLE_AFTER_MS, onCall: false })).toBe("idle");
    expect(presenceFromSignals({ lastInputAt: start, now: start + 5 * IDLE_AFTER_MS, onCall: true })).toBe("active");
  });
});

describe("desk heartbeat gap", () => {
  it("closes the open segment at the last heartbeat once heartbeats stop for more than two minutes", () => {
    const segment = { type: "active" as const, startedAt: start, endedAt: null, lastHeartbeatAt: start + 15_000 };
    const stillOpen = applyServerHeartbeat({
      segment,
      now: segment.lastHeartbeatAt + HEARTBEAT_GAP_MS,
      presence: "active",
    });
    expect(stillOpen.action).toBe("extend");

    const closed = applyServerHeartbeat({
      segment,
      now: segment.lastHeartbeatAt + HEARTBEAT_GAP_MS + 1,
      presence: "active",
    });
    expect(closed.action).toBe("gap");
    if (closed.action !== "gap") return;
    expect(closed.closeSessionAt).toBe(segment.lastHeartbeatAt);
    expect(closed.closed.endedAt).toBe(segment.lastHeartbeatAt);
    expect(spanSeconds(closed.closed.startedAt, closed.closed.endedAt)).toBe(15);

    expect(confirmedEnd(segment, segment.lastHeartbeatAt + HEARTBEAT_GAP_MS + 1)).toBe(segment.lastHeartbeatAt);
    expect(confirmedEnd(segment, segment.lastHeartbeatAt + 10_000)).toBe(segment.lastHeartbeatAt + 10_000);
  });

  it("closes a tab at the disconnect beacon after the refresh grace, and a gap still wins when heartbeats are older", () => {
    const pending = start + 10_000;
    expect(
      staleClose({ lastHeartbeatAt: start, pendingCloseAt: pending, now: pending + 44_999 }),
    ).toBeNull();
    expect(staleClose({ lastHeartbeatAt: start, pendingCloseAt: pending, now: pending + 45_000 })).toEqual({
      reason: "tab_closed",
      closeAt: pending,
    });
    expect(
      staleClose({
        lastHeartbeatAt: start,
        pendingCloseAt: pending,
        now: start + HEARTBEAT_GAP_MS + 1,
      }),
    ).toEqual({ reason: "heartbeat_gap", closeAt: start });
  });
});
