"use client";

import type { CallStage } from "@/lib/desk-flow";
import { Badge } from "./ui/badge";

const labels: Record<CallStage, string> = {
  loading: "Loading",
  ready: "Idle · ready to call",
  dialing: "Dialing",
  incoming: "Incoming call",
  answering: "Answering",
  active: "Connected",
  ending: "Ending call",
  reconciling: "Updating status",
};

function toneFor(stage: CallStage): "neutral" | "success" | "warn" | "accent" {
  if (stage === "incoming") return "warn";
  if (stage === "active") return "success";
  if (stage === "dialing" || stage === "answering") return "accent";
  if (stage === "ending" || stage === "reconciling") return "warn";
  return "neutral";
}

export function CallStatusBanner({ stage }: { stage: CallStage }) {
  return (
    <div className="call-status-banner">
      <Badge tone={toneFor(stage)} className={`status-${stage}`}>
        {labels[stage]}
      </Badge>
    </div>
  );
}