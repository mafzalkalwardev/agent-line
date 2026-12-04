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
