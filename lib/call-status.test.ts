import { describe, expect, it } from "vitest";
import { resolveFinishedCall } from "./call-status";

describe("resolveFinishedCall", () => {
  it("keeps an answered outbound call answered even when recovery asks for no_answer", () => {
    const result = resolveFinishedCall({
      direction: "outbound",
      answeredAt: "2026-12-04T10:00:20.000Z",
      storedDisposition: null,
      requestedDisposition: "no_answer",
      signal: "answered",
      elapsedMs: 45_000,
    });
    expect(result).toEqual({ disposition: "answered", callStatus: "answered" });
  });

  it("does not mark a long unanswered inbound as answered", () => {
    const result = resolveFinishedCall({
      direction: "inbound",
      answeredAt: null,
      storedDisposition: null,
      signal: null,
      elapsedMs: 120_000,
      hangupCause: "16",
    });
    expect(result.callStatus).toBe("no_answer");
    expect(result.disposition).toBe("no_answer");
    expect(result).not.toMatchObject({ callStatus: "answered" });
  });

  it("treats a gateway cancel as cancelled even when the line looks unreachable", () => {
    const cause16 = resolveFinishedCall({
      direction: "inbound",
      answeredAt: null,
      storedDisposition: null,
      signal: "unreachable",
      elapsedMs: 4_000,
      hangupCause: "16",
    });
    expect(cause16.callStatus).toBe("cancelled");
    expect(cause16.disposition).toBe("no_answer");
    const sip487 = resolveFinishedCall({
      direction: "inbound",
      answeredAt: null,
      storedDisposition: null,
      signal: "unreachable",
      elapsedMs: 3_000,
      hangupCause: "127",
      causeText: "487 Request Terminated",
      dialStatus: "CANCEL",
    });
    expect(sip487.callStatus).toBe("cancelled");
    expect(sip487.disposition).toBe("no_answer");
  });

  it("keeps a real network failure as failed", () => {
    const result = resolveFinishedCall({
      direction: "inbound",
      answeredAt: null,
      storedDisposition: null,
      signal: "unreachable",
      elapsedMs: 2_000,
      hangupCause: "34",
    });
    expect(result.callStatus).toBe("failed");
    expect(result.disposition).toBe("no_answer");
    const interworking = resolveFinishedCall({
      direction: "inbound",
      answeredAt: null,
      storedDisposition: null,
      signal: "unreachable",
      elapsedMs: 2_000,
      hangupCause: "127",
    });
    expect(interworking.callStatus).toBe("failed");
  });

  it("records an inbound caller who gives up while the desk is still ringing as missed", () => {
    const cause127 = resolveFinishedCall({
      direction: "inbound",
      answeredAt: null,
      storedDisposition: null,
      signal: "ringing",
      elapsedMs: 8_000,
      hangupCause: "127",
      causeText: "Interworking, unspecified",
    });
    expect(cause127).toEqual({ disposition: "no_answer", callStatus: "no_answer" });
    const bare127 = resolveFinishedCall({
      direction: "inbound",
      answeredAt: null,
      storedDisposition: null,
      signal: null,
      elapsedMs: 4_000,
      hangupCause: "127",
    });
    expect(bare127.callStatus).toBe("no_answer");
    const cause487 = resolveFinishedCall({
      direction: "inbound",
      answeredAt: null,
      storedDisposition: null,
      signal: null,
      elapsedMs: 5_000,
      hangupCause: "487",
      causeText: "Request Terminated",
    });
    expect(cause487).toEqual({ disposition: "no_answer", callStatus: "no_answer" });
  });

  it("marks an inbound the caller cancelled before answer as cancelled", () => {
    const result = resolveFinishedCall({
      direction: "inbound",
      answeredAt: null,
      storedDisposition: null,
      signal: "ringing",
      elapsedMs: 8_000,
      hangupCause: "16",
    });
    expect(result.callStatus).toBe("cancelled");
    expect(result.disposition).toBe("no_answer");
  });
});
