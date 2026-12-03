import { SHOP_TIMEZONE } from "./shop-timezone";

const zone = SHOP_TIMEZONE;

export function formatFriendlyDateTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const today = startOfDay(now, zone);
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  const start = startOfDay(date, zone);
  const time = date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: zone,
  });
  if (start.getTime() === today.getTime()) return `Today, ${time}`;
  if (start.getTime() === yesterday.getTime()) return `Yesterday, ${time}`;
  const datePart = date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
    timeZone: zone,
  });
  return `${datePart}, ${time}`;
}

function startOfDay(reference: Date, timeZone: string): Date {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(reference);
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  const d = Number(parts.find((p) => p.type === "day")?.value);
  return new Date(Date.UTC(y, m - 1, d));
}