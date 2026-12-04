import { inferCallStatusFromLegacy } from "./call-status";
import { confirmedEnd, type SegmentSpan, type SegmentType } from "./desk-activity";
import type { ReportRange } from "./report-ranges";
import { verifiedTalkSeconds } from "./talk-time";

export interface DeskReportCall {
  id: number;
  agentId: number | null;
  direction: string;
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  talkSecondsVerified: boolean;
  callStatus: string | null;
  disposition: string | null;
  outcome: string | null;
}

export interface DeskReportHistory {
  id: number;
  callId: number;
  outcome: string | null;
  createdAt: string;
}

export interface DeskReportRecording {
  callId: number;
  status: string;
}

export interface DeskReportSegment {
  sessionId: number;
  userId: number;
  type: SegmentType;
  startedAt: string;
  endedAt: string | null;
  lastHeartbeatAt: string;
}

export interface DeskReportSession {
  id: number;
  userId: number;
  loginAt: string;
  logoutAt: string | null;
  lastHeartbeatAt: string;
  closeReason: string | null;
}

export interface DeskAgentReport {
  agentId: number | null;
  agentName: string;
  onDeskSeconds: number;
  activeSeconds: number;
  idleSeconds: number;
  idlePeriods: number;
  sessions: number;
  callsMade: number;
  answered: number;
  missed: number;
  talkSeconds: number;
  averageCallSeconds: number;
  outcomeConfirmed: number;
  outcomeOnHold: number;
  outcomeCancelled: number;
  outcomeNotSet: number;
  recordings: number;
}

export interface DeskTimelineEntry {
  type: SegmentType;
  startedAt: string;
  endedAt: string;
  seconds: number;
}

export interface DeskSessionReport {
  id: number;
  agentId: number;
  agentName: string;
  loginAt: string;
  logoutAt: string | null;
  closeReason: string | null;
  activeSeconds: number;
  idleSeconds: number;
  onDeskSeconds: number;
  idlePeriods: number;
  timeline: DeskTimelineEntry[];
}

export interface DeskLiveRow {
  userId: number;
  displayName: string;
  online: boolean;
  state: "active" | "idle" | "on_call" | "offline";
  todayActiveSeconds: number;
  loginAt: string | null;
  lastHeartbeatAt: string | null;
}

export interface DeskReportPayload {
  range: ReportRange;
  timeZone: string;
  agents: DeskAgentReport[];
  totals: DeskAgentReport;
  sessions: DeskSessionReport[];
  charts: {
    activeVsIdle: { agentId: number | null; agentName: string; activeSeconds: number; idleSeconds: number }[];
    dailyActive: { date: string; activeSeconds: number }[];
    callsByUser: { agentName: string; made: number; answered: number; missed: number }[];
    outcomes: { key: string; label: string; count: number }[];
    heatmap: { hour: number; activeSeconds: number }[];
  };
}

export function buildDeskReport(input: {
  sessions: DeskReportSession[];
  segments: DeskReportSegment[];
  calls: DeskReportCall[];
  history: DeskReportHistory[];
  recordings: DeskReportRecording[];
  agentNames: Map<number, string>;
  range: ReportRange;
  now: Date;
  timeZone: string;
  filterAgentId?: number | null;
}): DeskReportPayload {
  const nowMs = input.now.getTime();
  const fromMs = input.range.fromUtc ? Date.parse(input.range.fromUtc) : null;
  const toMs = input.range.toUtc ? Date.parse(input.range.toUtc) : null;
  const names = input.agentNames;
  const wanted = input.filterAgentId;

  const segmentsBySession = new Map<number, DeskReportSegment[]>();
  for (const segment of input.segments) {
    if (wanted !== undefined && wanted !== null && segment.userId !== wanted) continue;
    const list = segmentsBySession.get(segment.sessionId) ?? [];
    list.push(segment);
    segmentsBySession.set(segment.sessionId, list);
  }

  const byAgent = new Map<number | null, DeskAgentReport>();
  for (const [id, name] of names) {
    if (wanted !== undefined && wanted !== null && id !== wanted) continue;
    byAgent.set(id, emptyAgent(id, name));
  }

  const hourMs = new Array<number>(24).fill(0);
  const dayMs = new Map<string, number>();
  const sessionReports: DeskSessionReport[] = [];

  for (const session of input.sessions) {
    if (wanted !== undefined && wanted !== null && session.userId !== wanted) continue;
    const segments = (segmentsBySession.get(session.id) ?? []).slice().sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    const timeline: DeskTimelineEntry[] = [];
    let activeSeconds = 0;
    let idleSeconds = 0;
    let idlePeriods = 0;
    for (const segment of segments) {
      const span = toSpan(segment);
      const end = confirmedEnd(span, nowMs);
      const overlap = overlapMs(span.startedAt, end, fromMs, toMs);
      if (overlap <= 0) continue;
      const seconds = Math.floor(overlap / 1000);
      const clippedStart = fromMs === null ? span.startedAt : Math.max(span.startedAt, fromMs);
      const clippedEnd = toMs === null ? end : Math.min(end, toMs);
      timeline.push({
        type: segment.type,
        startedAt: new Date(clippedStart).toISOString(),
        endedAt: new Date(clippedEnd).toISOString(),
        seconds,
      });
      if (segment.type === "active") {
        activeSeconds += seconds;
        addActivity(clippedStart, clippedEnd, input.timeZone, hourMs, dayMs);
      } else {
        idleSeconds += seconds;
        idlePeriods += 1;
      }
    }
    if (timeline.length === 0) continue;
    const agentName = names.get(session.userId) ?? `Agent ${session.userId}`;
    const row = byAgent.get(session.userId) ?? emptyAgent(session.userId, agentName);
    row.activeSeconds += activeSeconds;
    row.idleSeconds += idleSeconds;
    row.onDeskSeconds += activeSeconds + idleSeconds;
    row.idlePeriods += idlePeriods;
    row.sessions += 1;
    byAgent.set(session.userId, row);
    sessionReports.push({
      id: session.id,
      agentId: session.userId,
      agentName,
      loginAt: session.loginAt,
      logoutAt: session.logoutAt,
      closeReason: session.closeReason,
      activeSeconds,
      idleSeconds,
      onDeskSeconds: activeSeconds + idleSeconds,
      idlePeriods,
      timeline,
    });
  }

  const calls = input.calls.filter((call) => {
    if (wanted !== undefined && wanted !== null && call.agentId !== wanted) return false;
    return inRange(call.startedAt, fromMs, toMs);
  });
  const historyByCall = latestHistory(input.history);
  const recordingsByCall = new Map<number, number>();
  for (const recording of input.recordings) {
    if (recording.status !== "ready") continue;
    recordingsByCall.set(recording.callId, (recordingsByCall.get(recording.callId) ?? 0) + 1);
  }

  for (const call of calls) {
    const agentName = call.agentId ? names.get(call.agentId) ?? `Agent ${call.agentId}` : "Unassigned";
    const row = byAgent.get(call.agentId) ?? emptyAgent(call.agentId, agentName);
    if (call.direction === "outbound") row.callsMade += 1;
    const status = call.callStatus ?? inferCallStatusFromLegacy(call.disposition, call.endedAt);
    if (status === "answered") row.answered += 1;
    else if (status === "no_answer" || status === "busy") row.missed += 1;
    if (call.talkSecondsVerified) {
      row.talkSeconds += verifiedTalkSeconds(call.answeredAt, call.endedAt, input.now);
    }
    const outcome = historyByCall.get(call.id) ?? call.outcome;
    if (outcome === "confirmed") row.outcomeConfirmed += 1;
    else if (outcome === "on_hold") row.outcomeOnHold += 1;
    else if (outcome === "cancelled") row.outcomeCancelled += 1;
    else if (call.endedAt) row.outcomeNotSet += 1;
    row.recordings += recordingsByCall.get(call.id) ?? 0;
    byAgent.set(call.agentId, row);
  }

  for (const row of byAgent.values()) {
    row.averageCallSeconds = row.answered ? Math.round(row.talkSeconds / row.answered) : 0;
  }

  const agents = [...byAgent.values()].sort((a, b) => a.agentName.localeCompare(b.agentName));
  const totals = agents.reduce((acc, row) => mergeAgents(acc, row), emptyAgent(null, "All agents"));
  sessionReports.sort((a, b) => b.loginAt.localeCompare(a.loginAt) || a.id - b.id);

  const daily = dailySeries(dayMs, input.range, input.timeZone);

  return {
    range: input.range,
    timeZone: input.timeZone,
    agents,
    totals,
    sessions: sessionReports,
    charts: {
      activeVsIdle: agents.map((row) => ({
        agentId: row.agentId,
        agentName: row.agentName,
        activeSeconds: row.activeSeconds,
        idleSeconds: row.idleSeconds,
      })),
      dailyActive: daily,
      callsByUser: agents.map((row) => ({
        agentName: row.agentName,
        made: row.callsMade,
        answered: row.answered,
        missed: row.missed,
      })),
      outcomes: [
        { key: "confirmed", label: "Confirmed", count: totals.outcomeConfirmed },
        { key: "on_hold", label: "On hold", count: totals.outcomeOnHold },
        { key: "cancelled", label: "Cancelled", count: totals.outcomeCancelled },
        { key: "not_set", label: "Not set", count: totals.outcomeNotSet },
      ],
      heatmap: hourMs.map((ms, hour) => ({ hour, activeSeconds: Math.floor(ms / 1000) })),
    },
  };
}

export function deskReportToCsv(payload: DeskReportPayload): string {
  const summary = [
    "agent",
    "sessions",
    "on_desk_seconds",
    "active_seconds",
    "idle_seconds",
    "idle_periods",
    "calls_made",
    "answered",
    "missed",
    "talk_seconds",
    "avg_call_seconds",
    "outcome_confirmed",
    "outcome_on_hold",
    "outcome_cancelled",
    "outcome_not_set",
    "recordings",
  ];
  const lines = [summary.join(",")];
  for (const row of [...payload.agents, payload.totals]) {
    lines.push(
      [
        csv(row.agentName),
        row.sessions,
        row.onDeskSeconds,
        row.activeSeconds,
        row.idleSeconds,
        row.idlePeriods,
        row.callsMade,
        row.answered,
        row.missed,
        row.talkSeconds,
        row.averageCallSeconds,
        row.outcomeConfirmed,
        row.outcomeOnHold,
        row.outcomeCancelled,
        row.outcomeNotSet,
        row.recordings,
      ].join(","),
    );
  }
  lines.push("");
  lines.push(["session_id", "agent", "login_at", "logout_at", "close_reason", "active_seconds", "idle_seconds", "on_desk_seconds", "idle_periods"].join(","));
  for (const session of payload.sessions) {
    lines.push(
      [
        session.id,
        csv(session.agentName),
        csv(session.loginAt),
        csv(session.logoutAt),
        csv(session.closeReason),
        session.activeSeconds,
        session.idleSeconds,
        session.onDeskSeconds,
        session.idlePeriods,
      ].join(","),
    );
  }
  lines.push("");
  lines.push(["session_id", "segment_type", "started_at", "ended_at", "seconds"].join(","));
  for (const session of payload.sessions) {
    for (const segment of session.timeline) {
      lines.push([session.id, segment.type, csv(segment.startedAt), csv(segment.endedAt), segment.seconds].join(","));
    }
  }
  return `${lines.join("\n")}\n`;
}

export function overlapMs(start: number, end: number, fromMs: number | null, toMs: number | null): number {
  const clippedStart = fromMs === null ? start : Math.max(start, fromMs);
  const clippedEnd = toMs === null ? end : Math.min(end, toMs);
  return Math.max(0, clippedEnd - clippedStart);
}

export function addActivity(
  startMs: number,
  endMs: number,
  timeZone: string,
  hourMs: number[],
  dayMs: Map<string, number>,
): void {
  let cursor = startMs;
  let guard = 0;
  while (cursor < endMs && guard < 24 * 400) {
    guard += 1;
    const clock = zonedClock(cursor, timeZone);
    const into = clock.minute * 60_000 + clock.second * 1000 + (cursor % 1000);
    const boundary = cursor + (3_600_000 - into);
    const slice = Math.min(endMs, boundary);
    const delta = slice - cursor;
    if (delta <= 0) break;
    hourMs[clock.hour] = (hourMs[clock.hour] ?? 0) + delta;
    const date = `${clock.year}-${clock.month}-${clock.day}`;
    dayMs.set(date, (dayMs.get(date) ?? 0) + delta);
    cursor = slice;
  }
}

export function zonedClock(ms: number, timeZone: string): {
  year: string;
  month: string;
  day: string;
  hour: number;
  minute: number;
  second: number;
} {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms));
  const pick = (type: Intl.DateTimeFormatPartTypes) => formatted.find((part) => part.type === type)?.value ?? "";
  let hour = Number(pick("hour"));
  if (hour === 24) hour = 0;
  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour,
    minute: Number(pick("minute")),
    second: Number(pick("second")),
  };
}

function toSpan(segment: DeskReportSegment): SegmentSpan {
  return {
    type: segment.type,
    startedAt: Date.parse(segment.startedAt),
    endedAt: segment.endedAt ? Date.parse(segment.endedAt) : null,
    lastHeartbeatAt: Date.parse(segment.lastHeartbeatAt),
  };
}

function inRange(startedAt: string, fromMs: number | null, toMs: number | null): boolean {
  const t = Date.parse(startedAt);
  if (Number.isNaN(t)) return false;
  if (fromMs !== null && t < fromMs) return false;
  if (toMs !== null && t >= toMs) return false;
  return true;
}

function latestHistory(rows: DeskReportHistory[]): Map<number, string | null> {
  const sorted = rows.slice().sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
  const map = new Map<number, string | null>();
  for (const row of sorted) map.set(row.callId, row.outcome);
  return map;
}

function emptyAgent(agentId: number | null, agentName: string): DeskAgentReport {
  return {
    agentId,
    agentName,
    onDeskSeconds: 0,
    activeSeconds: 0,
    idleSeconds: 0,
    idlePeriods: 0,
    sessions: 0,
    callsMade: 0,
    answered: 0,
    missed: 0,
    talkSeconds: 0,
    averageCallSeconds: 0,
    outcomeConfirmed: 0,
    outcomeOnHold: 0,
    outcomeCancelled: 0,
    outcomeNotSet: 0,
    recordings: 0,
  };
}

function mergeAgents(a: DeskAgentReport, b: DeskAgentReport): DeskAgentReport {
  const merged = {
    ...a,
    onDeskSeconds: a.onDeskSeconds + b.onDeskSeconds,
    activeSeconds: a.activeSeconds + b.activeSeconds,
    idleSeconds: a.idleSeconds + b.idleSeconds,
    idlePeriods: a.idlePeriods + b.idlePeriods,
    sessions: a.sessions + b.sessions,
    callsMade: a.callsMade + b.callsMade,
    answered: a.answered + b.answered,
    missed: a.missed + b.missed,
    talkSeconds: a.talkSeconds + b.talkSeconds,
    outcomeConfirmed: a.outcomeConfirmed + b.outcomeConfirmed,
    outcomeOnHold: a.outcomeOnHold + b.outcomeOnHold,
    outcomeCancelled: a.outcomeCancelled + b.outcomeCancelled,
    outcomeNotSet: a.outcomeNotSet + b.outcomeNotSet,
    recordings: a.recordings + b.recordings,
  };
  merged.averageCallSeconds = merged.answered ? Math.round(merged.talkSeconds / merged.answered) : 0;
  return merged;
}

function dailySeries(dayMs: Map<string, number>, range: ReportRange, timeZone: string): { date: string; activeSeconds: number }[] {
  const filled = shopDays(range, timeZone);
  const dates = filled ?? [...dayMs.keys()].sort();
  return dates.map((date) => ({ date, activeSeconds: Math.floor((dayMs.get(date) ?? 0) / 1000) }));
}

function shopDays(range: ReportRange, timeZone: string): string[] | null {
  if (!range.fromUtc || !range.toUtc) return null;
  const end = Date.parse(range.toUtc);
  let cursor = Date.parse(range.fromUtc);
  if (Number.isNaN(cursor) || Number.isNaN(end) || cursor >= end) return [];
  const days: string[] = [];
  let guard = 0;
  while (cursor < end && guard < 20_000) {
    guard += 1;
    const clock = zonedClock(cursor, timeZone);
    const label = `${clock.year}-${clock.month}-${clock.day}`;
    if (days[days.length - 1] !== label) days.push(label);
    cursor += 3_600_000;
  }
  return days;
}

function csv(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const raw = String(value);
  if (/[",\n\r]/.test(raw)) return `"${raw.replace(/"/g, '""')}"`;
  return raw;
}

export function activeSecondsInRange(
  segments: DeskReportSegment[],
  userId: number,
  range: ReportRange,
  now: Date,
): number {
  const fromMs = range.fromUtc ? Date.parse(range.fromUtc) : null;
  const toMs = range.toUtc ? Date.parse(range.toUtc) : null;
  let total = 0;
  for (const segment of segments) {
    if (segment.userId !== userId || segment.type !== "active") continue;
    const span = toSpan(segment);
    total += Math.floor(overlapMs(span.startedAt, confirmedEnd(span, now.getTime()), fromMs, toMs) / 1000);
  }
  return total;
}
