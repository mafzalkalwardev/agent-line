import type { CallRecord, Channel } from "@/components/api";

export type DeskOperation = "dialing" | "answering" | "ending" | "saving";

export interface DeskFlowState {
  channels: Channel[];
  calls: CallRecord[];
  activeCallId: number | null;
  operation: { kind: DeskOperation; callId: number | null } | null;
  ready: boolean;
}

export type DeskFlowAction =
  | { type: "channels.sync"; channels: Channel[] }
  | { type: "calls.sync"; calls: CallRecord[]; simSlot: number | null }
  | { type: "operation.start"; kind: DeskOperation; callId: number | null }
  | { type: "operation.end" }
  | { type: "call.started"; call: CallRecord }
  | { type: "call.updated"; call: CallRecord }
  | { type: "call.ended"; call: CallRecord }
  | { type: "call.clearActive" }
  | { type: "reset" };

export const initialDeskFlow: DeskFlowState = {
  channels: [],
  calls: [],
  activeCallId: null,
  operation: null,
  ready: false,
};

export function reduceDeskFlow(state: DeskFlowState, action: DeskFlowAction): DeskFlowState {
  switch (action.type) {
    case "channels.sync": {
      const own = state.channels.find((channel) => channel.callId === state.activeCallId);
      const nextOwn = own
        ? action.channels.find((channel) => channel.slot === own.slot)
        : undefined;
      const activeCall = state.calls.find((call) => call.id === state.activeCallId);
      const activeCallId = nextOwn?.callId ?? (activeCall && !activeCall.endedAt ? state.activeCallId : null);
      return { ...state, channels: action.channels, activeCallId, ready: state.ready || action.channels.length > 0 };
    }
    case "calls.sync": {
      const merged = new Map(state.calls.map((call) => [call.id, call]));
      for (const call of action.calls) merged.set(call.id, mergeCall(merged.get(call.id), call));
      const calls = [...merged.values()].sort((a, b) => b.id - a.id).slice(0, 200);
      const own = action.simSlot ? state.channels.find((channel) => channel.slot === action.simSlot) : undefined;
      const channelCallId = own?.state !== "idle" ? own?.callId : null;
      const previous = state.activeCallId ? calls.find((call) => call.id === state.activeCallId) : undefined;
      const staleOpen = previous && !previous.endedAt ? previous.id : null;
      let nextId = channelCallId ?? (own && own.state === "idle" ? null : staleOpen);
      if (previous?.endedAt && !channelCallId) nextId = null;
      return { ...state, calls, activeCallId: nextId, ready: state.ready || state.channels.length > 0 };
    }
    case "operation.start":
      return { ...state, operation: { kind: action.kind, callId: action.callId } };
    case "operation.end":
      return { ...state, operation: null };
    case "call.started":
      return {
        ...state,
        calls: upsertCall(state.calls, action.call),
        activeCallId: action.call.id,
        operation: null,
      };
    case "call.updated":
      return { ...state, calls: upsertCall(state.calls, action.call), operation: null };
    case "call.ended":
      return {
        ...state,
        calls: upsertCall(state.calls, action.call),
        activeCallId: state.activeCallId === action.call.id ? null : state.activeCallId,
        operation: null,
      };
    case "call.clearActive":
      return { ...state, activeCallId: null, operation: null };
    case "reset":
      return initialDeskFlow;
  }
}

export type CallStage = "loading" | "ready" | "dialing" | "incoming" | "answering" | "active" | "ending" | "reconciling";

export function selectCallStage(state: DeskFlowState, simSlot: number | null): CallStage {
  if (!state.ready) return "loading";
  const own = simSlot ? state.channels.find((channel) => channel.slot === simSlot) : undefined;
  const callId = own?.callId ?? state.activeCallId;
  const call = callId ? state.calls.find((item) => item.id === callId) : undefined;
  if (call?.endedAt) {
    if (own?.callId === callId && own.state !== "idle") return "reconciling";
    return "ready";
  }
  const operation = state.operation;
  if (operation?.kind === "dialing") return "dialing";
  if (operation?.callId === callId && operation.kind === "answering") return "answering";
  if (operation?.callId === callId && operation.kind === "ending") return "ending";
  if (own?.state === "ringing") return own.direction === "inbound" ? "incoming" : "dialing";
  if (own?.state === "busy") return "active";
  if (call && !call.endedAt) return "reconciling";
  return "ready";
}

export function selectActiveCall(state: DeskFlowState, simSlot: number | null): CallRecord | null {
  const own = simSlot ? state.channels.find((channel) => channel.slot === simSlot) : undefined;
  const id = own?.callId ?? state.activeCallId;
  if (!id) return null;
  const call = state.calls.find((item) => item.id === id);
  return call && !call.endedAt ? call : null;
}

function upsertCall(calls: CallRecord[], next: CallRecord): CallRecord[] {
  const previous = calls.find((call) => call.id === next.id);
  return [mergeCall(previous, next), ...calls.filter((call) => call.id !== next.id)].sort((a, b) => b.id - a.id).slice(0, 200);
}

function mergeCall(previous: CallRecord | undefined, next: CallRecord): CallRecord {
  if (!previous?.endedAt || next.endedAt) return next;
  return {
    ...next,
    endedAt: previous.endedAt,
    disposition: next.disposition ?? previous.disposition,
    callStatus: next.callStatus ?? previous.callStatus,
    note: next.note || previous.note,
  };
}
