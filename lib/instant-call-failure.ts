import { parseCallInstant } from "./call-instant";

/** Outbound call that ended in under three seconds, usually before the GSM phone answered. */
export function isInstantFailedOutbound(
  call: { direction: string; startedAt: string; endedAt: string | null; disposition: string | null },
): boolean {
  if (call.direction !== "outbound" || !call.endedAt) return false;
  const start = parseCallInstant(call.startedAt);
  const end = parseCallInstant(call.endedAt);
  if (start === null || end === null) return false;
  if (end - start > 3000) return false;
  return call.disposition === "no_answer" || call.disposition === null;
}

export function instantCallFailureHint(trunkMode: string | null | undefined): string {
  if (trunkMode === "infinix") {
    return "The call ended right away. Check Voice SIP Agent on the shop phone, Shizuku after reboot, and the laptop link. Admin → Connection should show the phone online.";
  }
  return "The call ended right away. Check the phone line or gateway, then try again.";
}