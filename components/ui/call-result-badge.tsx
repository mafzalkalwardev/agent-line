import { callStatusLabel } from "@/lib/call-status";
import { callResultKind, callResultLabel, type CallResultKind } from "@/lib/call-result";

export function CallResultBadge({
  disposition,
  endedAt,
  callStatus,
}: {
  disposition: string | null;
  endedAt: string | null;
  callStatus?: string | null;
}) {
  const useStatus = Boolean(endedAt && callStatus && callStatus !== "in_progress");
  const kind = useStatus ? statusBadgeKind(callStatus!) : callResultKind({ disposition, endedAt });
  const label = useStatus ? callStatusLabel(callStatus) : callResultLabel(kind);
  return <span className={`result-badge result-${kind}`}>{label}</span>;
}

function statusBadgeKind(status: string): CallResultKind {
  if (status === "answered") return "answered";
  if (status === "no_answer" || status === "cancelled" || status === "busy" || status === "failed") return "no_answer";
  return "ended";
}

export function resultBadgeClass(kind: CallResultKind): string {
  return `result-badge result-${kind}`;
}