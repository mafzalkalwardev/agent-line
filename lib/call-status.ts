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

/** Map legacy disposition + ended state when call_status is empty. */
export function inferCallStatusFromLegacy(disposition: string | null, endedAt: string | null): CallStatus | null {
  if (!endedAt) return "in_progress";
  const raw = disposition?.trim() ?? "";
  if (raw === "answered") return "answered";
  if (raw === "no_answer") return "no_answer";
  if (raw === "callback" || raw === "order_confirmed") return "answered";
  return "failed";
}