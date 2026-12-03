import { describe, expect, it } from "vitest";
import { formatTalk, summarizeCalls, talkSeconds } from "./stats";

const lines = [
  { slot: 1, e164: "+923000000001" },
  { slot: 2, e164: "+923000000002" },
];

describe("call stats", () => {
  it("counts today's calls, total talk time, and the average", () => {
    const now = new Date("2026-12-01T15:00:00.000Z");
    const summary = summarizeCalls(
      [
        {
          startedAt: "2026-12-01T10:00:00.000Z",
          endedAt: "2026-12-01T10:02:30.000Z",
          direction: "outbound",
          simSlot: 1,
          simNumber: "+923000000001",
          agentName: "Line 1",
        },
        {
          startedAt: "2026-12-01T14:59:00.000Z",
          endedAt: null,
          direction: "inbound",
          simSlot: 2,
          simNumber: "+923000000002",
          agentName: "Line 2",
        },
        {
          startedAt: "2026-11-30T23:00:00.000Z",
          endedAt: "2026-11-30T23:10:00.000Z",
          direction: "outbound",
          simSlot: 1,
          simNumber: "+923000000001",
          agentName: "Line 1",
        },
      ],
      lines,
      now,
      "UTC",
    );

    expect(summary.today.calls).toBe(2);
    expect(summary.today.inbound).toBe(1);
    expect(summary.today.outbound).toBe(1);
    expect(summary.today.open).toBe(1);
    expect(summary.today.talkSeconds).toBe(210);
    expect(summary.today.averageSeconds).toBe(105);
    expect(summary.all.calls).toBe(3);
    expect(summary.hours[10]?.calls).toBe(1);
    expect(summary.hours[14]?.calls).toBe(1);
    expect(summary.lines[0]?.talkSeconds).toBe(150);
    expect(summary.lines[1]?.calls).toBe(1);
    expect(formatTalk(summary.today.talkSeconds)).toBe("3 min 30 sec");
  });

  it("buckets today and hourly charts in the business timezone", () => {
    const now = new Date("2026-12-03T04:30:00.000Z");
    const shop = summarizeCalls(
      [
        {
          startedAt: "2026-12-02T23:30:00.000Z",
          endedAt: "2026-12-03T00:00:00.000Z",
          direction: "outbound",
          simSlot: 1,
          simNumber: "+923000000001",
          agentName: "A",
        },
      ],
      lines,
      now,
      "America/New_York",
    );
    const utc = summarizeCalls(
      [
        {
          startedAt: "2026-12-02T23:30:00.000Z",
          endedAt: "2026-12-03T00:00:00.000Z",
          direction: "outbound",
          simSlot: 1,
          simNumber: "+923000000001",
          agentName: "A",
        },
      ],
      lines,
      now,
      "UTC",
    );
    expect(shop.today.calls).toBe(1);
    expect(utc.today.calls).toBe(0);
    expect(shop.hours[18]?.calls).toBe(1);
    expect(talkSeconds("2026-12-01T10:00:00.000Z", "2026-12-01T10:02:30.000Z", now)).toBe(150);
  });

  it("omits unconfigured SIM slots from line stats", () => {
    const now = new Date("2026-12-01T15:00:00.000Z");
    const summary = summarizeCalls(
      [],
      [
        { slot: 1, e164: "+923000000001" },
        { slot: 2, e164: "" },
      ],
      now,
      "UTC",
    );
    expect(summary.lines).toHaveLength(1);
    expect(summary.lines[0]?.slot).toBe(1);
  });
});

describe("formatTalk", () => {
  it("shows hours when talk exceeds 59 minutes", () => {
    expect(formatTalk(328 * 60 + 46)).toBe("5 h 28 min 46 sec");
    expect(formatTalk(3600)).toBe("1 h 0 min 0 sec");
  });

  it("keeps sub-hour format unchanged", () => {
    expect(formatTalk(90)).toBe("1 min 30 sec");
    expect(formatTalk(0)).toBe("0 min 0 sec");
  });
});