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
  trunkMode,
  shopPhoneRegistered,
  gatewayLine = false,
}: {
  channels: Channel[];
  mySlot: number | null;
  myName: string;
  stream: StreamState;
  pbx: PbxState;
  trunkMode?: string | null;
  shopPhoneRegistered?: boolean | null;
  /** This agent's line is a gateway phone, so the Infinix shop-phone status does not apply. */
  gatewayLine?: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const configured = useMemo(() => channels.filter((c) => c.e164), [channels]);
  const freeCount = configured.filter((c) => c.state === "idle").length;
  const manyLines = configured.length > 6;
  const visible = showAll
    ? configured
    : manyLines
      ? configured.filter((c) => c.slot === mySlot || c.state !== "idle")
      : configured;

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
      {manyLines ? (
        <button type="button" className="btn-quiet rack-toggle" onClick={() => setShowAll((open) => !open)}>
          {showAll ? "Show fewer lines" : `Show all ${configured.length} lines`}
        </button>
      ) : null}
      <p className="rack-connection hint">
        <span className={`connection-dot ${stream}`} />
        <span>
          {stream === "live" ? "Live updates on" : stream === "connecting" ? "Connecting…" : "Reconnecting…"}
          {pbx === "down" ? " · PBX offline" : ""}
          {!gatewayLine && trunkMode === "infinix" && shopPhoneRegistered === false ? " · Shop phone offline" : ""}
          {!gatewayLine && trunkMode === "infinix" && shopPhoneRegistered === true ? " · Shop phone on network" : ""}
        </span>
      </p>
    </aside>
  );
}