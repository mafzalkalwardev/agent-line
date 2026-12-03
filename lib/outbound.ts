import { parseNumber, type ParsedNumber } from "./numbers";
import { huntSim, type HuntChannel } from "./sim-hunt";

export type TrunkMode = "simulate" | "gateway" | "infinix";

export interface DialPlan {
  target: string;
  callerId: string;
}

export function nationalCallerId(e164: string): string {
  const parsed = parseNumber(e164);
  if (parsed.kind !== "pakistani") return "";
  return parsed.gateway;
}

export function buildDial(
  mode: TrunkMode,
  sim: HuntChannel,
  gatewayNumber: string,
  gatewayPhoneSlots: number[] = [],
): DialPlan {
  const callerId = nationalCallerId(sim.e164);
  if (mode === "simulate") return { target: "Local/s@simulate-trunk", callerId };
  if (mode === "infinix") {
    const slot = String(sim.slot).padStart(2, "0");
    // A redeemed Agent Line Gateway phone owns this desk line. Other lines stay on the laptop.
    const context = gatewayPhoneSlots.includes(sim.slot) ? "gw-out" : "infinix-out";
    return { target: `Local/${slot}-${gatewayNumber}@${context}`, callerId };
  }
  return { target: `PJSIP/${sim.dialPrefix}${gatewayNumber}@gateway`, callerId };
}

export function originateFields(mode: TrunkMode, sipUsername: string, target: string, callerId: string): Record<string, string> {
  const fields: Record<string, string> =
    mode === "infinix"
      ? {
          // /n keeps both Local legs. Media for the handset runs on PJSIP via
          // Dial U(infinix-media); this side only holds the originate leg.
          Channel: `${target}/n`,
          Context: "line-hold",
          Exten: "s",
          Priority: "1",
          Async: "true",
          Timeout: "7200000",
          EarlyMedia: "true",
        }
      : {
          Channel: `PJSIP/${sipUsername}`,
          Context: "click-to-call",
          Exten: "s",
          Priority: "1",
          Async: "true",
          Timeout: "30000",
        };
  if (callerId) fields.CallerID = callerId;
  return fields;
}

export function simulateExtension(slot: number, callerGateway: string): string {
  return `${String(slot).padStart(2, "0")}-${callerGateway.replace(/\D/g, "")}`;
}

export type OutboundFailure = {
  ok: false;
  reason: "invalid" | "confirm_international" | "lines_full";
  message: string;
};

export type OutboundSuccess = {
  ok: true;
  sim: HuntChannel;
  parsed: ParsedNumber;
  dial: DialPlan;
};

export function planOutbound(input: {
  rawNumber: string;
  confirmInternational: boolean;
  channels: HuntChannel[];
  mode: TrunkMode;
  ownSlot?: number;
  gatewayPhoneSlots?: number[];
}): OutboundFailure | OutboundSuccess {
  const parsed = parseNumber(input.rawNumber);
  if (parsed.kind === "invalid") {
    return { ok: false, reason: "invalid", message: "That number cannot be dialed." };
  }
  if (parsed.needsConfirm && !input.confirmInternational) {
    return {
      ok: false,
      reason: "confirm_international",
      message: "This is an international 00 number. Confirm before dialing.",
    };
  }
  let sim: HuntChannel | null;
  if (input.ownSlot) {
    const mine = input.channels.find((channel) => channel.slot === input.ownSlot) ?? null;
    if (!mine?.e164) return { ok: false, reason: "invalid", message: "Your SIM has no number yet." };
    if (mine.busy) return { ok: false, reason: "lines_full", message: "Your line is busy." };
    sim = mine;
  } else {
    sim = huntSim(input.channels);
    if (!sim) return { ok: false, reason: "lines_full", message: "All lines are full." };
  }
  const dedicated = input.gatewayPhoneSlots?.includes(sim.slot) === true;
  if (
    input.mode === "infinix" &&
    !dedicated &&
    sim.slot <= 2 &&
    input.channels.some((channel) => channel.slot <= 2 && channel.slot !== sim.slot && channel.busy)
  ) {
    return { ok: false, reason: "lines_full", message: "The Infinix is already on a call." };
  }
  return { ok: true, sim, parsed, dial: buildDial(input.mode, sim, parsed.gateway, input.gatewayPhoneSlots ?? []) };
}
