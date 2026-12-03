"use client";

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
  const freeCount = configured.filter((c) => c.state === "idle").length;
  const manyLines = configured.length > 6;
  const visible =
    showAll
      ? channels
      : unconfigured.length > 0
        ? channels.filter((c) => c.e164 && (c.slot === mySlot || c.state !== "idle"))
        : manyLines
          ? channels.filter((c) => c.slot === mySlot || c.state !== "idle")
          : channels;

  return (
    <aside className="rack-panel panel stack agent-rail" aria-label="Team phone lines">
      <div className="rack-header">
        <h2 className="display">SIM lines</h2>
        <span className={`connection-dot ${stream}`} aria-label={stream === "live" ? "Live line updates" : "Reconnecting live updates"} />
      </div>
      <p className="rack-summary">
        {channels.length === 0 ? "Loading SIM lines…" : configured.length === 0 ? "No lines configured" : `${freeCount} of ${configured.length} lines free`}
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
      {unconfigured.length > 0 || manyLines ? (
        <button type="button" className="btn-quiet rack-toggle" onClick={() => setShowAll((open) => !open)}>
          {showAll
            ? manyLines && unconfigured.length === 0
              ? "Show fewer lines"
              : "Hide empty slots"
            : unconfigured.length > 0
              ? `Show ${unconfigured.length} empty slot${unconfigured.length === 1 ? "" : "s"}`
              : `Show all ${configured.length} lines`}
        </button>
      ) : null}
      <p className="rack-connection hint">
        <span className={`connection-dot ${stream}`} />
        {stream === "live" ? "Connected" : stream === "connecting" ? "Connecting…" : "Reconnecting…"}
        {pbx === "down" ? " · PBX offline" : ""}
      </p>
    </aside>
  );
}