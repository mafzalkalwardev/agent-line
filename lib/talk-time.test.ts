import { describe, expect, it } from "vitest";
import { verifiedTalkSeconds } from "./talk-time";

describe("verified talk time", () => {
  const now = new Date("2026-12-03T12:00:00.000Z");

  it("returns 0 without answered_at", () => {
    expect(verifiedTalkSeconds(null, "2026-12-03T12:00:30.000Z", now)).toBe(0);
  });

  it("measures answered to ended", () => {
    expect(verifiedTalkSeconds("2026-12-03T11:59:00.000Z", "2026-12-03T12:00:30.000Z", now)).toBe(90);
  });

  it("uses now for open calls", () => {
    expect(verifiedTalkSeconds("2026-12-03T11:59:30.000Z", null, now)).toBe(30);
  });
});