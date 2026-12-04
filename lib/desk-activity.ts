/** Desk presence. The server counts time from heartbeats it received, never from a client total. */

export const IDLE_AFTER_MS = 60_000;
export const HEARTBEAT_GAP_MS = 120_000;
export const HEARTBEAT_EVERY_MS = 15_000;
/** A closed tab beacons immediately. A refresh beacons too, then heartbeats again inside this window. */
export const TAB_CLOSE_GRACE_MS = 45_000;

export type SegmentType = "active" | "idle";

export interface SegmentSpan {
  type: SegmentType;
  startedAt: number;
  endedAt: number | null;
  lastHeartbeatAt: number;
}

export interface ClosedSegment {
  type: SegmentType;
  startedAt: number;
  endedAt: number;
}

export type HeartbeatDecision =
  | { action: "gap"; closed: ClosedSegment; closeSessionAt: number; segment: null }
  | { action: "extend"; closed: null; closeSessionAt: null; segment: SegmentSpan }
  | { action: "transition"; closed: ClosedSegment; closeSessionAt: null; segment: SegmentSpan };

export function presenceFromSignals(input: {
  lastInputAt: number;
  now: number;
  onCall: boolean;
  idleAfterMs?: number;
}): SegmentType {
  if (input.onCall) return "active";
  const idleAfter = input.idleAfterMs ?? IDLE_AFTER_MS;
  if (input.now - input.lastInputAt >= idleAfter) return "idle";
  return "active";
}

/** Idle is accepted only when the client says so and no call is in progress. */
export function presenceFromClient(input: { presence?: unknown; onCall?: unknown }, serverOnCall: boolean): SegmentType {
  if (serverOnCall || input.onCall === true) return "active";
  return input.presence === "idle" ? "idle" : "active";
}

export function spanSeconds(startedAt: number, endedAt: number): number {
  if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt) || endedAt <= startedAt) return 0;
  return Math.floor((endedAt - startedAt) / 1000);
}

/**
 * Fold one server-received heartbeat into the open segment.
 * A gap longer than two minutes closes the segment at the previous heartbeat.
 * A presence change closes the old segment at this heartbeat and opens the next.
 */
export function applyServerHeartbeat(input: {
  segment: SegmentSpan;
  now: number;
  presence: SegmentType;
  gapMs?: number;
}): HeartbeatDecision {
  const gapMs = input.gapMs ?? HEARTBEAT_GAP_MS;
  const segment = input.segment;
  if (input.now - segment.lastHeartbeatAt > gapMs) {
    return {
      action: "gap",
      closed: {
        type: segment.type,
        startedAt: segment.startedAt,
        endedAt: segment.lastHeartbeatAt,
      },
      closeSessionAt: segment.lastHeartbeatAt,
      segment: null,
    };
  }
  if (input.presence !== segment.type) {
    return {
      action: "transition",
      closed: {
        type: segment.type,
        startedAt: segment.startedAt,
        endedAt: input.now,
      },
      closeSessionAt: null,
      segment: {
        type: input.presence,
        startedAt: input.now,
        endedAt: null,
        lastHeartbeatAt: input.now,
      },
    };
  }
  return {
    action: "extend",
    closed: null,
    closeSessionAt: null,
    segment: { ...segment, lastHeartbeatAt: input.now },
  };
}

/** Close an open session when heartbeats stopped, or a tab-close beacon was not followed by a refresh. */
export function staleClose(input: {
  lastHeartbeatAt: number;
  pendingCloseAt: number | null;
  now: number;
  gapMs?: number;
  graceMs?: number;
}): { reason: "heartbeat_gap" | "tab_closed"; closeAt: number } | null {
  const gapMs = input.gapMs ?? HEARTBEAT_GAP_MS;
  const graceMs = input.graceMs ?? TAB_CLOSE_GRACE_MS;
  if (input.now - input.lastHeartbeatAt > gapMs) {
    return { reason: "heartbeat_gap", closeAt: input.lastHeartbeatAt };
  }
  if (input.pendingCloseAt !== null && input.now - input.pendingCloseAt >= graceMs) {
    return { reason: "tab_closed", closeAt: input.pendingCloseAt };
  }
  return null;
}

/** End used when reading an open segment. Fresh sessions count through `now`; stale ones stop at the last heartbeat. */
export function confirmedEnd(segment: SegmentSpan, now: number, gapMs = HEARTBEAT_GAP_MS): number {
  if (segment.endedAt !== null) return segment.endedAt;
  if (now - segment.lastHeartbeatAt > gapMs) return segment.lastHeartbeatAt;
  return now;
}

export function formatDeskClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const remain = safe % 60;
  return [hours, minutes, remain].map((part) => String(part).padStart(2, "0")).join(":");
}

export interface DeskTimerSnapshot {
  sessionId: number;
  loginAt: string;
  presence: SegmentType;
  onCall: boolean;
  closedActiveSeconds: number;
  closedIdleSeconds: number;
  segmentStartedAt: string;
  lastHeartbeatAt: string;
  serverNow: string;
}
