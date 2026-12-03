import { businessTimeZone } from "./business-timezone";

export type ReportRangeKey =
  | "today"
  | "yesterday"
  | "this_week"
  | "this_month"
  | "all_time"
  | "custom";

export interface ReportRange {
  key: ReportRangeKey;
  fromUtc: string | null;
  toUtc: string | null;
  label: string;
}

/** Inclusive shop-local range → UTC ISO bounds [from, to). */
export function resolveReportRange(
  key: ReportRangeKey,
  timeZone: string,
  now: Date,
  customFrom?: string,
  customTo?: string,
): ReportRange {
  const tz = timeZone || businessTimeZone(undefined);
  if (key === "all_time") {
    return { key, fromUtc: null, toUtc: null, label: "All time" };
  }
  if (key === "custom" && customFrom && customTo) {
    const fromUtc = shopLocalDayStartUtc(customFrom, tz);
    const toUtc = shopLocalDayEndExclusiveUtc(customTo, tz);
    return { key, fromUtc, toUtc, label: `${customFrom} – ${customTo}` };
  }
  const parts = shopParts(now, tz);
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  if (key === "today") {
    return {
      key,
      fromUtc: shopLocalDayStartUtc(today, tz),
      toUtc: shopLocalDayEndExclusiveUtc(today, tz),
      label: "Today",
    };
  }
  if (key === "yesterday") {
    const y = previousShopDay(today, tz);
    return {
      key,
      fromUtc: shopLocalDayStartUtc(y, tz),
      toUtc: shopLocalDayEndExclusiveUtc(y, tz),
      label: "Yesterday",
    };
  }
  if (key === "this_week") {
    const monday = weekMondayShopDay(today, tz);
    return {
      key,
      fromUtc: shopLocalDayStartUtc(monday, tz),
      toUtc: shopLocalDayEndExclusiveUtc(today, tz),
      label: "This week",
    };
  }
  const monthStart = `${parts.year}-${parts.month}-01`;
  return {
    key,
    fromUtc: shopLocalDayStartUtc(monthStart, tz),
    toUtc: shopLocalDayEndExclusiveUtc(today, tz),
    label: "This month",
  };
}

function shopParts(date: Date, timeZone: string): { year: string; month: string; day: string } {
  const formatted = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
  const [year, month, day] = formatted.split("-");
  return { year, month, day };
}

function shopLocalDayStartUtc(ymd: string, timeZone: string): string {
  const guess = new Date(`${ymd}T00:00:00.000Z`);
  const offset = shopUtcOffsetMinutes(guess, timeZone);
  return new Date(guess.getTime() - offset * 60_000).toISOString();
}

function shopLocalDayEndExclusiveUtc(ymd: string, timeZone: string): string {
  const next = nextCalendarDay(ymd);
  return shopLocalDayStartUtc(next, timeZone);
}

function nextCalendarDay(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

function previousShopDay(ymd: string, timeZone: string): string {
  const start = new Date(shopLocalDayStartUtc(ymd, timeZone));
  start.setUTCDate(start.getUTCDate() - 1);
  return shopParts(start, timeZone).year +
    "-" +
    shopParts(start, timeZone).month +
    "-" +
    shopParts(start, timeZone).day;
}

function weekMondayShopDay(todayYmd: string, timeZone: string): string {
  const start = new Date(shopLocalDayStartUtc(todayYmd, timeZone));
  const weekday = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short" }).format(start);
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const day = map[weekday] ?? 0;
  const mondayOffset = day === 0 ? -6 : 1 - day;
  start.setUTCDate(start.getUTCDate() + mondayOffset);
  const p = shopParts(start, timeZone);
  return `${p.year}-${p.month}-${p.day}`;
}

function shopUtcOffsetMinutes(at: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "shortOffset",
    hour: "2-digit",
  }).formatToParts(at);
  const tz = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
  const match = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(tz) ?? /UTC([+-])(\d{1,2})/.exec(tz);
  if (!match) return 0;
  const sign = match[1] === "-" ? -1 : 1;
  const hours = Number(match[2]);
  const mins = Number(match[3] ?? 0);
  return sign * (hours * 60 + mins);
}