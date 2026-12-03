import { describe, expect, it } from "vitest";
import { parseCallInstant } from "./call-instant";
import { talkSeconds } from "./stats";

describe("call-instant", () => {
  it("treats legacy space timestamps as UTC", () => {
    const start = "2026-12-02T23:23:16.358Z";
    const legacyEnd = "2026-12-02 23:52:02";
    expect(talkSeconds(start, legacyEnd, new Date("2026-12-02T23:59:00.000Z"))).toBe(1726);
    expect(parseCallInstant(legacyEnd)).toBe(Date.parse("2026-12-02T23:52:02.000Z"));
  });

  it("uses now when end is missing for open calls", () => {
    const start = "2026-12-02T23:00:00.000Z";
    const now = new Date("2026-12-02T23:05:00.000Z");
    expect(talkSeconds(start, null, now)).toBe(300);
  });
});