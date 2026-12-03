import { parseCallInstant } from "./call-instant";
import { talkSeconds } from "./stats";

/** Explains Answered rows that show 0 sec duration (display only; does not alter stored data). */
export function zeroAnsweredDurationReason(
  call: { startedAt: string; endedAt: string | null; disposition: string | null },
  now: Date,
): string | null {
  if (call.disposition !== "answered" || !call.endedAt) return null;
  const seconds = talkSeconds(call.startedAt, call.endedAt, now);
  if (seconds > 0) return null;

  const start = parseCallInstant(call.startedAt);
  const end = parseCallInstant(call.endedAt);
  if (start === null || end === null) return "Start or end time could not be parsed for duration math.";
  if (end < start) return "End time is before start time in the database, so duration is shown as 0.";
  if (Math.abs(end - start) < 1000) {
    return "Started and ended in the same second (or sub-second). Common when Hang up runs immediately after answer or disposition is saved on close.";
  }
  return "Duration rounded to 0 seconds from stored timestamps.";
}

export const ZERO_ANSWERED_DURATION_HELP =
  "Answered with 0 sec is still shown exactly as stored. It usually means startedAt and endedAt fall in the same clock second, not that the agent lied about answering.";