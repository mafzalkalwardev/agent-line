/**
 * What the shop phone line is doing for one call, as Asterisk reports it.
 *
 * Voice SIP Agent does not relay GSM early media (the real ringback, busy
 * tone, or network announcements), so the desk plays a matching tone from
 * these signals instead. "ringing" comes from the phone's SIP 180, "busy"
 * from its 486, and the rest from Dial's DIALSTATUS.
 */
export type LineSignalState = "ringing" | "answered" | "busy" | "unreachable" | "no_answer";

export interface LineSignal {
  callId: number;
  state: LineSignalState;
  at: string;
}

export type LineTone = "ringback" | "busy" | "unreachable" | null;

/** Map Asterisk Dial ${DIALSTATUS} to a line signal. ANSWER/CANCEL carry no tone. */
export function lineSignalFromDialStatus(status: string | undefined): LineSignalState | null {
  switch ((status ?? "").trim().toUpperCase()) {
    case "BUSY":
      return "busy";
    case "CONGESTION":
    case "CHANUNAVAIL":
      return "unreachable";
    case "NOANSWER":
      return "no_answer";
    case "ANSWER":
      return "answered";
    default:
      return null;
  }
}

/** Final results must not be overwritten by a late "ringing" or "answered". */
export function mergeLineSignal(previous: LineSignalState | undefined, next: LineSignalState): LineSignalState {
  if (previous === "busy" || previous === "unreachable" || previous === "no_answer") return previous;
  if (previous === "answered" && next === "ringing") return previous;
  return next;
}

/** Tone the desk should play for a signal. */
export function toneForSignal(state: LineSignalState | undefined): LineTone {
  if (state === "ringing") return "ringback";
  if (state === "busy") return "busy";
  if (state === "unreachable") return "unreachable";
  return null;
}

export function lineSignalMessage(state: LineSignalState | undefined): string {
  switch (state) {
    case "busy":
      return "Busy: the number is on another call.";
    case "unreachable":
      return "The number could not be reached (switched off, no signal, or the network refused the call).";
    case "no_answer":
      return "No answer.";
    default:
      return "";
  }
}
