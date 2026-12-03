import { parseCallInstant } from "./call-instant";

export interface StatCall {
  startedAt: string;
  endedAt: string | null;
  direction: string;
  simSlot: number | null;
  simNumber: string;
  agentName: string;
}

export interface LineStat {
  slot: number;
  e164: string;
  calls: number;
  talkSeconds: number;
}

export interface CallSummary {
  today: {
    calls: number;
    inbound: number;
    outbound: number;
    talkSeconds: number;
    averageSeconds: number;
    open: number;
  };
  all: {
    calls: number;
    talkSeconds: number;
    averageSeconds: number;
  };
  hours: { hour: number; calls: number; talkSeconds: number }[];
  lines: LineStat[];
}

export function talkSeconds(startedAt: string, endedAt: string | null, now: Date): number {
  const start = parseCallInstant(startedAt);
  let end = parseCallInstant(endedAt);
  if (start === null) return 0;
  if (end === null) end = now.getTime();
  if (end < start) return 0;
  return Math.round((end - start) / 1000);
}

export function formatTalk(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const remain = safe % 60;
  if (hours > 0) return `${hours} h ${minutes} min ${remain} sec`;
  return `${minutes} min ${remain} sec`;
}

export function summarizeCalls(
  calls: StatCall[],
  lines: { slot: number; e164: string }[],
  now: Date,
  timeZone: string,
): CallSummary {
  const todayKey = dayKey(now.toISOString(), timeZone);
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, calls: 0, talkSeconds: 0 }));
  const bySlot = new Map<number, LineStat>(
    lines.map((line) => [line.slot, { slot: line.slot, e164: line.e164, calls: 0, talkSeconds: 0 }]),
  );
  const today = { calls: 0, inbound: 0, outbound: 0, talkSeconds: 0, averageSeconds: 0, open: 0 };
  const all = { calls: 0, talkSeconds: 0, averageSeconds: 0 };

  for (const call of calls) {
    const seconds = talkSeconds(call.startedAt, call.endedAt, now);
    const when = stamp(call.startedAt, timeZone);
    if (!when) continue;
    all.calls += 1;
    all.talkSeconds += seconds;
    if (when.day !== todayKey) continue;
    today.calls += 1;
    today.talkSeconds += seconds;
    if (!call.endedAt) today.open += 1;
    if (call.direction === "inbound") today.inbound += 1;
    if (call.direction === "outbound") today.outbound += 1;
    const hour = hours[when.hour];
    if (hour) {
      hour.calls += 1;
      hour.talkSeconds += seconds;
    }
    if (call.simSlot) {
      const line = bySlot.get(call.simSlot) ?? { slot: call.simSlot, e164: call.simNumber, calls: 0, talkSeconds: 0 };
      line.calls += 1;
      line.talkSeconds += seconds;
      if (!line.e164) line.e164 = call.simNumber;
      bySlot.set(call.simSlot, line);
    }
  }

  today.averageSeconds = today.calls ? Math.round(today.talkSeconds / today.calls) : 0;
  all.averageSeconds = all.calls ? Math.round(all.talkSeconds / all.calls) : 0;
  return {
    today,
    all,
    hours,
    lines: [...bySlot.values()].filter((line) => Boolean(line.e164?.trim())).sort((a, b) => a.slot - b.slot),
  };
}

function dayKey(iso: string, timeZone: string): string {
  return stamp(iso, timeZone)?.day ?? "";
}

function stamp(iso: string, timeZone: string): { day: string; hour: number } | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const hour = Number(value("hour"));
  return {
    day: `${value("year")}-${value("month")}-${value("day")}`,
    hour: hour === 24 ? 0 : hour,
  };
}
