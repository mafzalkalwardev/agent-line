import { describe, expect, it } from "vitest";
import { lineSignalFromDialStatus, lineSignalMessage, mergeLineSignal, toneForSignal } from "./line-signal";

describe("line signal", () => {
  it("maps Dial status to a signal", () => {
    expect(lineSignalFromDialStatus("BUSY")).toBe("busy");
    expect(lineSignalFromDialStatus("CONGESTION")).toBe("unreachable");
    expect(lineSignalFromDialStatus("CHANUNAVAIL")).toBe("unreachable");
    expect(lineSignalFromDialStatus("NOANSWER")).toBe("no_answer");
    expect(lineSignalFromDialStatus("ANSWER")).toBe("answered");
    expect(lineSignalFromDialStatus("CANCEL")).toBeNull();
    expect(lineSignalFromDialStatus(undefined)).toBeNull();
  });

  it("keeps final results", () => {
    expect(mergeLineSignal(undefined, "ringing")).toBe("ringing");
    expect(mergeLineSignal("ringing", "answered")).toBe("answered");
    expect(mergeLineSignal("answered", "ringing")).toBe("answered");
    expect(mergeLineSignal("busy", "answered")).toBe("busy");
    expect(mergeLineSignal("ringing", "busy")).toBe("busy");
  });

  it("picks a tone", () => {
    expect(toneForSignal("ringing")).toBe("ringback");
    expect(toneForSignal("busy")).toBe("busy");
    expect(toneForSignal("unreachable")).toBe("unreachable");
    expect(toneForSignal("answered")).toBeNull();
    expect(toneForSignal(undefined)).toBeNull();
    expect(lineSignalMessage("busy")).toMatch(/Busy/);
  });
});
