"use client";

import type { PbxState, StreamState } from "./desk-types";

export function ConnectionBanner({
  stream,
  pbx,
  lineBoardReady,
  lineFree,
  ownSlot,
}: {
  stream: StreamState;
  pbx: PbxState;
  lineBoardReady: boolean;
  lineFree: boolean;
  ownSlot: number | null;
}) {
  if (lineBoardReady && lineFree && stream === "live" && pbx === "up") return null;

  let headline = "Checking your desk connection…";
  let detail = "SIM lines and Asterisk status are loading.";

  if (stream !== "live") {
    headline = "Live line updates are reconnecting";
    detail = "New calls stay disabled until live updates recover.";
  } else if (!lineBoardReady) {
    headline = "SIM line board has not loaded";
    detail = "Calling is disabled until all ten lines appear.";
  } else if (pbx === "down") {
    headline = "Asterisk is offline";
    detail = "The PBX is not reachable. Ask an admin to check the server.";
  } else if (!lineFree && ownSlot) {
    headline = `Line ${ownSlot} is in use`;
    detail = "Hang up the current call before dialing again.";
  }

  return (
    <p className="connection-banner" role="status">
      <strong>{headline}</strong>
      <span>{detail}</span>
    </p>
  );
}