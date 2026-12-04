export const CALL_STATUSES = ["in_progress", "answered", "no_answer", "busy", "failed", "cancelled"] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];

export function callStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "answered":
      return "Answered";
    case "no_answer":
      return "No answer";
    case "busy":
      return "Busy";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    case "in_progress":
      return "In progress";
    default:
      return "Unknown";
  }
}

/** Inbound dialplan waits 120s, then hangs up. A shorter end is the caller leaving. */
export const INBOUND_CANCEL_BEFORE_MS = 110_000;

const FAILED_CAUSES = new Set(["1", "34", "38", "44", "127"]);
const WRAP_UP = new Set(["answered", "callback", "order_confirmed"]);

export interface FinishedCallInput {
  direction: string;
  answeredAt: string | null;
  storedDisposition: string | null;
  /** Disposition the closer asked for. System recovery often passes no_answer. */
  requestedDisposition?: string | null;
  signal?: string | null;
  elapsedMs: number;
  hangupCause?: string | null;
  /** Asterisk Hangup Cause-txt, or a SIP reason such as "487 Request Terminated". */
  causeText?: string | null;
  /** Dial() status when the leg was a Dial, including CANCEL. */
  dialStatus?: string | null;
}

const RINGING_ABANDON_CAUSES = new Set(["127", "487"]);

/**
 * Inbound caller hung up while the desk was still ringing.
 *
 * The gateway logs `cellular:ENDED -> sip:RINGING` and `sip ended: 487 CANCELLED`.
 * Asterisk then reports cause 487, or cause 127 (Interworking) whose Cause-txt does not
 * mention 487. PR #25 only treats the latter as a caller cancel when the text or DialStatus
 * already says so, so a bare 127 was stored as failed. `no_answer` is the missed-call status.
 */
export function isInboundRingingAbandon(input: FinishedCallInput): boolean {
  if (input.answeredAt || input.signal === "answered") return false;
  if (input.direction !== "inbound") return false;
  if (input.elapsedMs >= INBOUND_CANCEL_BEFORE_MS) return false;
  const signal = input.signal ?? null;
  if (signal === "busy" || signal === "unreachable" || signal === "no_answer") return false;
  return RINGING_ABANDON_CAUSES.has((input.hangupCause ?? "").trim());
}

/** Caller hung up before answer: SIP CANCEL/487, or a normal clear (16/0) from the gateway leg. */
export function isCallerCancel(input: FinishedCallInput): boolean {
  if (input.answeredAt || input.signal === "answered") return false;
  const dial = (input.dialStatus ?? "").trim().toUpperCase();
  if (dial === "CANCEL") return true;
  const text = `${input.causeText ?? ""} ${input.hangupCause ?? ""}`.toLowerCase();
  if (text.includes("487") || text.includes("request terminated") || text.includes("cancel")) return true;
  const cause = (input.hangupCause ?? "").trim();
  if (input.direction === "inbound" && (cause === "16" || cause === "0") && input.elapsedMs < INBOUND_CANCEL_BEFORE_MS) {
    return true;
  }
  return false;
}

/**
 * How a call should be stored when it ends.
 * An answered call keeps call_status answered and does not pick up a system no_answer.
 * An inbound that rings out the 120s wait is no_answer. A caller who hangs up while the desk is
 * still ringing, including Asterisk cause 127 or 487, is no_answer (missed). Other caller cancels
 * are cancelled.
 */
export function resolveFinishedCall(input: FinishedCallInput): { disposition: string | null; callStatus: CallStatus } {
  const requested = input.requestedDisposition?.trim() || "";
  const stored = input.storedDisposition?.trim() || "";
  const answered = Boolean(input.answeredAt) || input.signal === "answered";
  if (answered) {
    const chosen = WRAP_UP.has(requested) ? requested : WRAP_UP.has(stored) ? stored : "answered";
    return { disposition: chosen, callStatus: "answered" };
  }
  if (isInboundRingingAbandon(input)) return { disposition: stored || "no_answer", callStatus: "no_answer" };
  if (isCallerCancel(input)) return { disposition: stored || "no_answer", callStatus: "cancelled" };
  if (input.signal === "busy") return { disposition: stored || "no_answer", callStatus: "busy" };
  if (input.signal === "unreachable") return { disposition: stored || "no_answer", callStatus: "failed" };
  if (input.signal === "no_answer") return { disposition: stored || "no_answer", callStatus: "no_answer" };
  if (requested === "callback" || requested === "order_confirmed" || requested === "answered") {
    return { disposition: requested, callStatus: "answered" };
  }
  if (input.direction === "inbound") {
    if (input.elapsedMs >= INBOUND_CANCEL_BEFORE_MS) {
      return { disposition: stored || "no_answer", callStatus: "no_answer" };
    }
    const cause = (input.hangupCause ?? "").trim();
    if (FAILED_CAUSES.has(cause)) return { disposition: stored || null, callStatus: "failed" };
    return { disposition: stored || "no_answer", callStatus: "cancelled" };
  }
  return { disposition: stored || requested || "no_answer", callStatus: "no_answer" };
}

/** Map legacy disposition + ended state when call_status is empty. */
export function inferCallStatusFromLegacy(disposition: string | null, endedAt: string | null): CallStatus | null {
  if (!endedAt) return "in_progress";
  const raw = disposition?.trim() ?? "";
  if (raw === "answered") return "answered";
  if (raw === "no_answer") return "no_answer";
  if (raw === "callback" || raw === "order_confirmed") return "answered";
  return "failed";
}