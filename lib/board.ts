export interface BoardChannel {
  slot: number;
  e164: string;
  dialPrefix: string;
  isPrimary: boolean;
  state: "idle" | "ringing" | "busy";
  agentName: string | null;
  agentUsername: string | null;
  remoteNumber: string | null;
  direction: "inbound" | "outbound" | null;
  callId: number | null;
}

export type BoardEvent =
  | { type: "sims"; sims: Pick<BoardChannel, "slot" | "e164" | "dialPrefix" | "isPrimary">[] }
  | {
      type: "ringing";
      slot: number;
      remoteNumber: string;
      direction: "inbound" | "outbound";
      callId: number;
    }
  | { type: "answered"; slot: number; agentName: string; agentUsername: string }
  | { type: "idle"; slot: number };

export function toHuntChannels(state: BoardChannel[]) {
  return state.map((channel) => ({
    slot: channel.slot,
    e164: channel.e164,
    dialPrefix: channel.dialPrefix,
    isPrimary: channel.isPrimary,
    busy: channel.state !== "idle",
  }));
}

export function initialBoard(count = 10): BoardChannel[] {
  return Array.from({ length: count }, (_, index) => ({
    slot: index + 1,
    e164: "",
    dialPrefix: `${index + 1}*`,
    isPrimary: index === 0,
    state: "idle",
    agentName: null,
    agentUsername: null,
    remoteNumber: null,
    direction: null,
    callId: null,
  }));
}

export function reduceBoard(state: BoardChannel[], event: BoardEvent): BoardChannel[] {
  if (event.type === "sims") {
    return state.map((channel) => {
      const sim = event.sims.find((item) => item.slot === channel.slot);
      if (!sim) return channel;
      return { ...channel, e164: sim.e164, dialPrefix: sim.dialPrefix, isPrimary: sim.isPrimary };
    });
  }
  return state.map((channel) => {
    if (channel.slot !== event.slot) return channel;
    if (event.type === "ringing") {
      return {
        ...channel,
        state: "ringing",
        remoteNumber: event.remoteNumber,
        direction: event.direction,
        callId: event.callId,
        agentName: null,
        agentUsername: null,
      };
    }
    if (event.type === "answered") {
      return { ...channel, state: "busy", agentName: event.agentName, agentUsername: event.agentUsername };
    }
    return {
      ...channel,
      state: "idle",
      agentName: null,
      agentUsername: null,
      remoteNumber: null,
      direction: null,
      callId: null,
    };
  });
}
