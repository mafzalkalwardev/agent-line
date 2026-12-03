import { callResultKind, callResultLabel, type CallResultKind } from "@/lib/call-result";

export function CallResultBadge({ disposition, endedAt }: { disposition: string | null; endedAt: string | null }) {
  const kind = callResultKind({ disposition, endedAt });
  return <span className={`result-badge result-${kind}`}>{callResultLabel(kind)}</span>;
}

export function resultBadgeClass(kind: CallResultKind): string {
  return `result-badge result-${kind}`;
}