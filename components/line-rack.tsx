"use client";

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
  const line = mySlot ? channels.find((channel) => channel.slot === mySlot) : undefined;

  return (
    <aside className="rack-panel panel stack agent-rail" aria-label="Your phone line">
      <div className="rack-header">
        <h2 className="display">Your line</h2>
        <span className={`connection-dot ${stream}`} aria-label={stream === "live" ? "Live line updates" : "Reconnecting live updates"} />
      </div>
      <p className="rack-summary">
        {!mySlot ? "No line assigned" : !line ? "Loading your line…" : line.e164 || "Number not set"}
      </p>
      <div className="rack rack-compact">
        {line ? (
          <SimLamp state={line.state} mine slot={line.slot}>
            <strong>
              <span className="status-dot" />
              Line {line.slot}
              {line.isPrimary ? <span className="primary-mark">Primary</span> : null}
            </strong>
            <small>{line.e164 || "Not configured"}</small>
            <small className="line-state">
              {line.state === "idle" ? "Free" : line.state === "ringing" ? (line.direction === "inbound" ? "Incoming" : "Calling") : "On call"}
            </small>
            <small>Your line · {myName}</small>
          </SimLamp>
        ) : (
          <p className="hint">{mySlot ? "Waiting for your line…" : "Ask an admin to assign your line."}</p>
        )}
      </div>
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