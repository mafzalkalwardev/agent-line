import { describe, expect, it } from "vitest";
import type { CallRecord, Channel } from "@/components/api";
import { initialDeskFlow, reduceDeskFlow, selectActiveCall, selectCallStage } from "./desk-flow";

const channel = (patch: Partial<Channel> = {}): Channel => ({
  slot: 1,
  e164: "+923001234567",
  dialPrefix: "1*",
  isPrimary: true,
  state: "idle",
  agentName: "Agent One",
  agentUsername: "agent1",
  remoteNumber: null,
  direction: null,
  callId: null,
  ...patch,
});

const call = (patch: Partial<CallRecord> = {}): CallRecord => ({
  id: 10,
  direction: "outbound",
  simSlot: 1,
  simNumber: "+923001234567",
  remoteNumber: "+923009876543",
  startedAt: "2026-12-02T12:00:00.000Z",
  endedAt: null,
  disposition: null,
  note: "",
  agent: null,
  customer: null,
  ...patch,
});

describe("desk call state machine", () => {
  it("moves from outbound dialing to active only when the assigned line is busy", () => {
    let state = reduceDeskFlow(initialDeskFlow, { type: "channels.sync", channels: [channel()] });
    state = reduceDeskFlow(state, { type: "operation.start", kind: "dialing", callId: null });
    expect(selectCallStage(state, 1)).toBe("dialing");
    state = reduceDeskFlow(state, { type: "call.started", call: call() });
    state = reduceDeskFlow(state, {
      type: "channels.sync",
      channels: [channel({ state: "ringing", direction: "outbound", callId: 10, remoteNumber: "+923009876543" })],
    });
    expect(selectCallStage(state, 1)).toBe("dialing");
    state = reduceDeskFlow(state, {
      type: "channels.sync",
      channels: [channel({ state: "busy", direction: "outbound", callId: 10, remoteNumber: "+923009876543" })],
    });
    expect(selectCallStage(state, 1)).toBe("active");
    expect(selectActiveCall(state, 1)?.id).toBe(10);
  });

  it("keeps inbound answer and hang-up as distinct transitions", () => {
    let state = reduceDeskFlow(initialDeskFlow, {
      type: "channels.sync",
      channels: [channel({ state: "ringing", direction: "inbound", callId: 10, remoteNumber: "+923009876543" })],
    });
    state = reduceDeskFlow(state, { type: "calls.sync", calls: [call({ direction: "inbound" })], simSlot: 1 });
    expect(selectCallStage(state, 1)).toBe("incoming");
    state = reduceDeskFlow(state, { type: "operation.start", kind: "answering", callId: 10 });
    expect(selectCallStage(state, 1)).toBe("answering");
    state = reduceDeskFlow(state, { type: "operation.end" });
    state = reduceDeskFlow(state, {
      type: "channels.sync",
      channels: [channel({ state: "busy", direction: "inbound", callId: 10, remoteNumber: "+923009876543" })],
    });
    expect(selectCallStage(state, 1)).toBe("active");
    state = reduceDeskFlow(state, { type: "operation.start", kind: "ending", callId: 10 });
    expect(selectCallStage(state, 1)).toBe("ending");
  });

  it("stays loading until channel data arrives even after calls sync", () => {
    let state = reduceDeskFlow(initialDeskFlow, { type: "calls.sync", calls: [call()], simSlot: 1 });
    expect(state.ready).toBe(false);
    expect(selectCallStage(state, 1)).toBe("loading");
    state = reduceDeskFlow(state, { type: "channels.sync", channels: [channel()] });
    expect(state.ready).toBe(true);
    expect(selectCallStage(state, 1)).toBe("ready");
  });

  it("does not let an out-of-order active poll resurrect an ended call", () => {
    let state = reduceDeskFlow(initialDeskFlow, { type: "call.started", call: call() });
    state = reduceDeskFlow(state, { type: "call.ended", call: call({ endedAt: "2026-12-02T12:02:00.000Z" }) });
    state = reduceDeskFlow(state, { type: "calls.sync", calls: [call()], simSlot: 1 });
    expect(selectActiveCall(state, 1)).toBeNull();
    expect(state.calls.find((item) => item.id === 10)?.endedAt).toBe("2026-12-02T12:02:00.000Z");
  });

  it("returns ready when the call ended and the line is idle", () => {
    let state = reduceDeskFlow(initialDeskFlow, { type: "channels.sync", channels: [channel()] });
    state = reduceDeskFlow(state, { type: "call.started", call: call() });
    state = reduceDeskFlow(state, {
      type: "calls.sync",
      calls: [call({ endedAt: "2026-12-02T12:02:00.000Z" })],
      simSlot: 1,
    });
    expect(selectCallStage(state, 1)).toBe("ready");
    expect(selectActiveCall(state, 1)).toBeNull();
  });

  it("clears an ended call instead of trusting a stale busy line", () => {
    let state = reduceDeskFlow(initialDeskFlow, { type: "call.started", call: call() });
    state = reduceDeskFlow(state, {
      type: "channels.sync",
      channels: [channel({ state: "busy", callId: 10, direction: "outbound" })],
    });
    state = reduceDeskFlow(state, { type: "calls.sync", calls: [call({ endedAt: "2026-12-02T12:02:00.000Z" })], simSlot: 1 });
    expect(selectCallStage(state, 1)).toBe("reconciling");
    expect(selectActiveCall(state, 1)).toBeNull();
  });
});
