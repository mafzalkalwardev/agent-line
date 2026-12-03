export const CALL_OUTCOMES = ["confirmed", "on_hold", "cancelled"] as const;
export type CallOutcome = (typeof CALL_OUTCOMES)[number];

export function isCallOutcome(value: string): value is CallOutcome {
  return (CALL_OUTCOMES as readonly string[]).includes(value);
}

export function outcomeLabel(outcome: string | null | undefined): string {
  switch (outcome) {
    case "confirmed":
      return "Confirmed";
    case "on_hold":
      return "On hold";
    case "cancelled":
      return "Cancelled";
    default:
      return "Not set";
  }
}