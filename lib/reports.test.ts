import { describe, expect, it } from "vitest";
import { buildCallReport } from "./reports";
import { resolveReportRange } from "./report-ranges";
import type { CallRow } from "./schema";

describe("reports", () => {
  it("counts verified talk only", () => {
    const rows: CallRow[] = [
      {
        id: 1,
        agentId: 2,
        customerId: null,
        direction: "outbound",
        simSlot: 1,
        simNumber: "+923001234567",
        remoteNumber: "+923009876543",
        startedAt: "2026-12-03T06:00:00.000Z",
        answeredAt: "2026-12-03T06:01:00.000Z",
        endedAt: "2026-12-03T06:02:00.000Z",
        talkSecondsVerified: true,
        callStatus: "answered",
        disposition: "answered",
        outcome: "confirmed",
        outcomeNote: "",
        outcomeSetAt: null,
        outcomeSetBy: null,
        note: "",
      },
      {
        id: 2,
        agentId: 2,
        customerId: null,
        direction: "outbound",
        simSlot: 1,
        simNumber: "+923001234567",
        remoteNumber: "+923001111111",
        startedAt: "2026-12-03T07:00:00.000Z",
        answeredAt: null,
        endedAt: "2026-12-03T07:00:45.000Z",
        talkSecondsVerified: false,
        callStatus: "no_answer",
        disposition: "no_answer",
        outcome: null,
        outcomeNote: "",
        outcomeSetAt: null,
        outcomeSetBy: null,
        note: "",
      },
    ];
    const range = resolveReportRange("all_time", "Asia/Karachi", new Date("2026-12-03T12:00:00.000Z"));
    const report = buildCallReport(rows, new Map([[2, "Ali"]]), range, new Date("2026-12-03T12:00:00.000Z"), 2);
    expect(report.agents[0]?.talkSeconds).toBe(60);
    expect(report.agents[0]?.answered).toBe(1);
    expect(report.agents[0]?.noAnswer).toBe(1);
    expect(report.agents[0]?.outcomeConfirmed).toBe(1);
    expect(report.agents[0]?.outcomeNotSet).toBe(1);
  });
});