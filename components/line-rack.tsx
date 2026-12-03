"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Channel } from "./api";
import type { PbxState, StreamState } from "./desk-types";
import { SimLamp } from "./sim-lamp";

export function LineRack({
  channels,
  mySlot,
  myName,
  stream,
  pbx,
}: {
  channels: Channel[];
  mySlot: number | null;
  myName: string;
  stream: StreamState;
  pbx: PbxState;
}) {
  const [showAll, setShowAll] = useState(false);
  const configured = useMemo(() => channels.filter((c) => c.e164), [channels]);
  const unconfigured = useMemo(() => channels.filter((c) => !c.e164), [channels]);
  const freeCount = channels.filter((c) => c.state === "idle").length;
  const visible =
    showAll || unconfigured.length === 0
      ? channels
      : channels.filter((c) => c.e164 && (c.slot === mySlot || c.state !== "idle"));

  return (
    <aside className="rack-panel panel stack agent-rail" aria-label="Team phone lines">
      <div className="rack-header">
        <div>
          <p className="eyebrow">Exchange</p>
          <h2 className="display">SIM lines</h2>
        </div>
        <span className={`connection-dot ${stream}`} aria-label={stream === "live" ? "Live line updates" : "Reconnecting live updates"} />
      </div>
      <p className="rack-summary">
        {channels.length === 0 ? "Loading SIM lines…" : `${freeCount} of ${channels.length} lines free`}
      </p>
      <div className="rack rack-compact">
        {visible.map((channel) => (
          <SimLamp key={channel.slot} state={channel.state} mine={channel.slot === mySlot} slot={channel.slot}>
            <strong>
              <span className="status-dot" />
              Line {channel.slot}
              {channel.isPrimary ? <span className="primary-mark">Primary</span> : null}
            </strong>
            <small>{channel.e164 || "Not configured"}</small>
            <small className="line-state">
              {channel.state === "idle" ? "Free" : channel.state === "ringing" ? (channel.direction === "inbound" ? "Incoming" : "Calling") : "On call"}
            </small>
            {channel.slot === mySlot ? <small>Your line · {myName}</small> : channel.agentName ? <small>{channel.agentName}</small> : null}
          </SimLamp>
        ))}
        {channels.length === 0 ? <p className="hint">Waiting for line board…</p> : null}
      </div>
      {unconfigured.length > 0 ? (
        <button type="button" className="btn-quiet rack-toggle" onClick={() => setShowAll((open) => !open)}>
          {showAll ? "Show active lines only" : `Show all ${configured.length} configured + empty slots`}
        </button>
      ) : null}
      <div className="stack system-status system-status-compact">
        <p>
          <span className={`connection-dot ${stream}`} />
          Live: {stream === "live" ? "Connected" : stream === "connecting" ? "Connecting" : "Reconnecting"}
        </p>
        <p>
          <span className={`connection-dot ${pbx}`} />
          Asterisk: {pbx === "up" ? "Connected" : pbx === "connecting" ? "Checking" : "Offline"}
        </p>
      </div>
      <Link className="button-link btn-quiet" href="/history">
        Recent calls
      </Link>
    </aside>
  );
}