/** Values stored in `calls.disposition` (see runtime DISPOSITIONS). */
export const CANONICAL_DISPOSITIONS = ["answered", "no_answer", "callback", "order_confirmed"] as const;

export type CallResultKind =
  | "answered"
  | "no_answer"
  | "callback"
  | "order_confirmed"
  | "in_progress"
  | "ended";

export type CallResultInput = {
  endedAt: string | null;
  disposition: string | null;
};

/**
 * Maps DB fields to a display kind. Does not use "Failed" for missing or unknown dispositions.
 *
 * | endedAt | disposition (raw)     | kind          | label (via callResultLabel) |
 * |---------|------------------------|---------------|-----------------------------|
 * | null    | any                    | in_progress   | In progress                 |
 * | set     | answered               | answered      | Answered                    |
 * | set     | no_answer              | no_answer     | No answer                   |
 * | set     | callback               | callback      | Call back                   |
 * | set     | order_confirmed        | order_confirmed | Order confirmed           |
 * | set     | null, "", whitespace   | ended         | Ended                       |
 * | set     | any other string       | ended         | Ended                       |
 */
export function callResultKind(call: CallResultInput): CallResultKind {
  if (!call.endedAt?.trim()) return "in_progress";
  const raw = call.disposition?.trim() ?? "";
  if (raw === "answered") return "answered";
  if (raw === "no_answer") return "no_answer";
  if (raw === "callback") return "callback";
  if (raw === "order_confirmed") return "order_confirmed";
  return "ended";
}

export function callResultLabel(kind: CallResultKind, rawDisposition?: string | null): string {
  switch (kind) {
    case "answered":
      return "Answered";
    case "no_answer":
      return "No answer";
    case "callback":
      return "Call back";
    case "order_confirmed":
      return "Order confirmed";
    case "in_progress":
      return "In progress";
    case "ended":
      return "Ended";
    default:
      return "Ended";
  }
}

export function callResultRows(): { raw: string; kind: CallResultKind; label: string }[] {
  return [
    { raw: "(endedAt null)", kind: "in_progress", label: callResultLabel("in_progress") },
    { raw: "answered", kind: "answered", label: callResultLabel("answered") },
    { raw: "no_answer", kind: "no_answer", label: callResultLabel("no_answer") },
    { raw: "callback", kind: "callback", label: callResultLabel("callback") },
    { raw: "order_confirmed", kind: "order_confirmed", label: callResultLabel("order_confirmed") },
    { raw: "(empty)", kind: "ended", label: callResultLabel("ended") },
    { raw: "(unknown)", kind: "ended", label: callResultLabel("ended") },
  ];
}

export function callDirectionLabel(direction: string): string {
  return direction === "inbound" ? "Incoming" : "Outgoing";
}