"use client";

import type { CallStage } from "@/lib/desk-flow";

const labels: Record<CallStage, string> = {
  loading: "Connecting",
  ready: "Ready",
  dialing: "Calling",
  incoming: "Incoming",
  answering: "Answering",
  active: "Connected",
  ending: "Ending",
  reconciling: "Syncing",
};

export function AgentStatusBar({
  stage,
  lineLabel,
  numberLabel,
  connectionIssue,
}: {
  stage: CallStage;
  lineLabel: string;
  numberLabel: string;
  connectionIssue?: string | null;
}) {
  return (
    <div className="agent-status-bar" role="status">
      <span className="agent-status-state">{labels[stage]}</span>
      <span className="agent-status-sep" aria-hidden>·</span>
      <span className="text-nowrap">{lineLabel}</span>
      <span className="agent-status-sep" aria-hidden>·</span>
      <span className="text-nowrap agent-status-number">{numberLabel}</span>
      {connectionIssue ? <p className="agent-status-detail">{connectionIssue}</p> : null}
    </div>
  );
}