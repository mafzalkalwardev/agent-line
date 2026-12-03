export type CallResultKind =
  | "answered"
  | "no_answer"
  | "callback"
  | "order_confirmed"
  | "in_progress"
  | "ended"
  | "failed";

export function callResultKind(call: {
  endedAt: string | null;
  disposition: string | null;
}): CallResultKind {
  if (!call.endedAt) return "in_progress";
  if (call.disposition === "answered") return "answered";
  if (call.disposition === "no_answer") return "no_answer";
  if (call.disposition === "callback") return "callback";
  if (call.disposition === "order_confirmed") return "order_confirmed";
  if (!call.disposition) return "failed";
  return "ended";
}

export function callResultLabel(kind: CallResultKind): string {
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
    case "failed":
      return "Failed";
    default:
      return "Ended";
  }
}

export function callDirectionLabel(direction: string): string {
  return direction === "inbound" ? "Incoming" : "Outgoing";
}