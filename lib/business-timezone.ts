/** Calendar and report boundaries for the shop. */
export const DEFAULT_BUSINESS_TIMEZONE = "Asia/Karachi";

export function businessTimeZone(settingsValue: string | undefined): string {
  const trimmed = settingsValue?.trim();
  return trimmed || process.env.AGENT_LINE_TIMEZONE?.trim() || DEFAULT_BUSINESS_TIMEZONE;
}