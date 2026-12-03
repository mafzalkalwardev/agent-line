/** Calendar day and friendly times for the shop (admin + agents). */
export const SHOP_TIMEZONE = "America/New_York";

export function shopCalendarDay(iso: string, now = new Date(), timeZone = SHOP_TIMEZONE): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  if (!y || !m || !d) return null;
  return `${y}-${m}-${d}`;
}

export function isShopToday(iso: string, now = new Date(), timeZone = SHOP_TIMEZONE): boolean {
  const day = shopCalendarDay(iso, now, timeZone);
  const today = shopCalendarDay(now.toISOString(), now, timeZone);
  return Boolean(day && today && day === today);
}