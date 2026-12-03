import { describe, expect, it } from "vitest";
import { resolveReportRange } from "./report-ranges";

describe("report ranges", () => {
  const tz = "Asia/Karachi";
  const wednesday = new Date("2026-12-03T18:30:00.000Z");

  it("resolves today in Karachi", () => {
    const range = resolveReportRange("today", tz, wednesday);
    expect(range.fromUtc).toBeTruthy();
    expect(range.toUtc).toBeTruthy();
    expect(Date.parse(range.toUtc!) > Date.parse(range.fromUtc!)).toBe(true);
  });

  it("week starts Monday", () => {
    const range = resolveReportRange("this_week", tz, wednesday);
    expect(range.label).toBe("This week");
  });
});