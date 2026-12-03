import { parseCallInstant } from "./call-instant";

/** Verified talk time only (answered_at → ended_at). */
export function verifiedTalkSeconds(
  answeredAt: string | null | undefined,
  endedAt: string | null | undefined,
  now: Date,
): number {
  const start = parseCallInstant(answeredAt);
  if (start === null) return 0;
  let end = parseCallInstant(endedAt);
  if (end === null) end = now.getTime();
  if (end < start) return 0;
  return Math.round((end - start) / 1000);
}

export function talkTimeLabel(verified: boolean, seconds: number): string {
  if (!verified) return "Unverified";
  if (seconds <= 0) return "0 sec";
  return String(seconds);
}