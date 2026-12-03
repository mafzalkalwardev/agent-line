import { describe, expect, it } from "vitest";
import { callResultKind, callResultLabel } from "./call-result";

describe("call-result", () => {
  it("maps disposition and ended state", () => {
    expect(callResultKind({ endedAt: null, disposition: null })).toBe("in_progress");
    expect(callResultLabel(callResultKind({ endedAt: "x", disposition: "answered" }))).toBe("Answered");
    expect(callResultKind({ endedAt: "x", disposition: null })).toBe("ended");
    expect(callResultLabel("ended")).toBe("Ended");
  });
});