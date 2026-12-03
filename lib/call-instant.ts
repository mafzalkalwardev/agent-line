/**
 * Parse call timestamps from the DB or API.
 * Legacy rows store `YYYY-MM-DD HH:MM:SS` as UTC without a suffix; JS would parse that as local time.
 */
export function parseCallInstant(value: string | null | undefined): number | null {
  if (!value?.trim()) return null;
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)) {
    const iso = `${trimmed.replace(" ", "T")}Z`;
    const t = Date.parse(iso);
    return Number.isFinite(t) ? t : null;
  }
  const t = Date.parse(trimmed);
  return Number.isFinite(t) ? t : null;
}

export function normalizeCallInstant(value: string | null | undefined): string | null {
  const t = parseCallInstant(value);
  return t === null ? value?.trim() || null : new Date(t).toISOString();
}