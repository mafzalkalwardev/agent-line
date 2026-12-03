import { describe, expect, it } from "vitest";
import { zeroAnsweredDurationReason } from "./call-duration";

const now = new Date("2026-12-03T12:00:00.000Z");

describe("zeroAnsweredDurationReason", () => {
  it("returns null when not answered or duration positive", () => {
    expect(
      zeroAnsweredDurationReason(
        { startedAt: "2026-12-03T10:00:00.000Z", endedAt: "2026-12-03T10:01:00.000Z", disposition: "answered" },
        now,
      ),
    ).toBeNull();
    expect(
      zeroAnsweredDurationReason(
        { startedAt: "2026-12-03T10:00:00.000Z", endedAt: null, disposition: "answered" },
        now,
      ),
    ).toBeNull();
  });

  it("explains same-second answered calls", () => {
    const reason = zeroAnsweredDurationReason(
      {
        startedAt: "2026-12-03T10:00:00.000Z",
        endedAt: "2026-12-03T10:00:00.000Z",
        disposition: "answered",
      },
      now,
    );
    expect(reason).toMatch(/same second/i);
  });
});