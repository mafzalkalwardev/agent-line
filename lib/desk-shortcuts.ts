export function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  return target.isContentEditable;
}

export const DISPOSITION_KEYS: Record<string, string> = {
  "1": "answered",
  "2": "no_answer",
  "3": "callback",
  "4": "order_confirmed",
};