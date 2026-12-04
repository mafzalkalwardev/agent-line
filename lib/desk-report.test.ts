import { describe, expect, it } from "vitest";
import { addActivity, buildDeskReport, deskReportToCsv, type DeskReportCall } from "./desk-report";
import { resolveReportRange } from "./report-ranges";

const now = new Date("2026-12-03T12:00:00.000Z");

function call(patch: Partial<DeskReportCall> & Pick<DeskReportCall, "id" | "agentId" | "startedAt">): DeskReportCall {
  return {
    direction: "outbound",
    answeredAt: null,
    endedAt: patch.startedAt,
    talkSecondsVerified: false,
    callStatus: "no_answer",
    disposition: "no_answer",
    outcome: null,
    ...patch,
  };
}

describe("desk report aggregation", () => {
  it("joins sessions, outcome history, and recordings for each agent in the range", () => {
    const range = resolveReportRange("all_time", "Asia/Karachi", now);
    const report = buildDeskReport({
      sessions: [
        {
          id: 1,
          userId: 2,
          loginAt: "2026-12-03T06:00:00.000Z",
          logoutAt: "2026-12-03T06:12:00.000Z",
          lastHeartbeatAt: "2026-12-03T06:12:00.000Z",
          closeReason: "logout",
        },
        {
          id: 2,
          userId: 3,
          loginAt: "2026-12-03T07:00:00.000Z",
          logoutAt: "2026-12-03T07:05:00.000Z",
          lastHeartbeatAt: "2026-12-03T07:05:00.000Z",
          closeReason: "logout",
        },
      ],
      segments: [
        {
          sessionId: 1,
          userId: 2,
          type: "active",
          startedAt: "2026-12-03T06:00:00.000Z",
          endedAt: "2026-12-03T06:10:00.000Z",
          lastHeartbeatAt: "2026-12-03T06:10:00.000Z",
        },
        {
          sessionId: 1,
          userId: 2,
          type: "idle",
          startedAt: "2026-12-03T06:10:00.000Z",
          endedAt: "2026-12-03T06:12:00.000Z",
          lastHeartbeatAt: "2026-12-03T06:12:00.000Z",
        },
        {
          sessionId: 2,
          userId: 3,
          type: "active",
          startedAt: "2026-12-03T07:00:00.000Z",
          endedAt: "2026-12-03T07:05:00.000Z",
          lastHeartbeatAt: "2026-12-03T07:05:00.000Z",
        },
      ],
      calls: [
        call({
          id: 10,
          agentId: 2,
          startedAt: "2026-12-03T06:01:00.000Z",
          answeredAt: "2026-12-03T06:01:00.000Z",
          endedAt: "2026-12-03T06:02:00.000Z",
          talkSecondsVerified: true,
          callStatus: "answered",
          disposition: "answered",
          outcome: "cancelled",
        }),
        call({
          id: 11,
          agentId: 2,
          startedAt: "2026-12-03T06:05:00.000Z",
          callStatus: "no_answer",
        }),
        call({
          id: 12,
          agentId: 3,
          direction: "inbound",
          startedAt: "2026-12-03T07:01:00.000Z",
          callStatus: "busy",
        }),
        call({
          id: 13,
          agentId: 2,
          direction: "inbound",
          startedAt: "2026-12-03T06:06:00.000Z",
          endedAt: null,
          callStatus: "in_progress",
          disposition: null,
        }),
      ],
      history: [
        { id: 1, callId: 10, outcome: "cancelled", createdAt: "2026-12-03T06:02:00.000Z" },
        { id: 2, callId: 10, outcome: "confirmed", createdAt: "2026-12-03T06:03:00.000Z" },
      ],
      recordings: [
        { callId: 10, status: "ready" },
        { callId: 10, status: "failed" },
        { callId: 11, status: "pending" },
      ],
      agentNames: new Map([
        [2, "Ali"],
        [3, "Sara"],
      ]),
      range,
      now,
      timeZone: "Asia/Karachi",
    });

    const ali = report.agents.find((row) => row.agentId === 2);
    const sara = report.agents.find((row) => row.agentId === 3);
    expect(ali).toMatchObject({
      activeSeconds: 600,
      idleSeconds: 120,
      onDeskSeconds: 720,
      idlePeriods: 1,
      sessions: 1,
      callsMade: 2,
      answered: 1,
      missed: 1,
      talkSeconds: 60,
      averageCallSeconds: 60,
      outcomeConfirmed: 1,
      outcomeNotSet: 1,
      recordings: 1,
    });
    expect(sara).toMatchObject({
      activeSeconds: 300,
      callsMade: 0,
      missed: 1,
      recordings: 0,
    });
    expect(report.totals.activeSeconds).toBe(900);
    expect(report.totals.recordings).toBe(1);
    expect(report.sessions.find((session) => session.id === 1)?.timeline.map((entry) => entry.type)).toEqual(["active", "idle"]);
    expect(report.charts.heatmap.reduce((sum, cell) => sum + cell.activeSeconds, 0)).toBe(900);
    expect(report.charts.outcomes.find((row) => row.key === "confirmed")?.count).toBe(1);

    const filtered = buildDeskReport({
      sessions: report.sessions.map((session) => ({
        id: session.id,
        userId: session.agentId,
        loginAt: session.loginAt,
        logoutAt: session.logoutAt,
        lastHeartbeatAt: session.logoutAt ?? session.loginAt,
        closeReason: session.closeReason,
      })),
      segments: [
        {
          sessionId: 1,
          userId: 2,
          type: "active",
          startedAt: "2026-12-03T06:00:00.000Z",
          endedAt: "2026-12-03T06:10:00.000Z",
          lastHeartbeatAt: "2026-12-03T06:10:00.000Z",
        },
      ],
      calls: [],
      history: [],
      recordings: [],
      agentNames: new Map([[2, "Ali"], [3, "Sara"]]),
      range,
      now,
      timeZone: "Asia/Karachi",
      filterAgentId: 2,
    });
    expect(filtered.agents.map((row) => row.agentId)).toEqual([2]);

    const csv = deskReportToCsv(report);
    expect(csv.split("\n")[0]).toContain("active_seconds");
    expect(csv).toContain("Ali");
    expect(csv).toContain("session_id");
  });

  it("clips a segment to the shop day and puts the active part on the Karachi hour", () => {
    const range = resolveReportRange("custom", "Asia/Karachi", now, "2026-12-03", "2026-12-03");
    const report = buildDeskReport({
      sessions: [
        {
          id: 4,
          userId: 2,
          loginAt: "2026-12-03T18:30:00.000Z",
          logoutAt: "2026-12-03T19:30:00.000Z",
          lastHeartbeatAt: "2026-12-03T19:30:00.000Z",
          closeReason: "logout",
        },
      ],
      segments: [
        {
          sessionId: 4,
          userId: 2,
          type: "active",
          startedAt: "2026-12-03T18:30:00.000Z",
          endedAt: "2026-12-03T19:30:00.000Z",
          lastHeartbeatAt: "2026-12-03T19:30:00.000Z",
        },
      ],
      calls: [],
      history: [],
      recordings: [],
      agentNames: new Map([[2, "Ali"]]),
      range,
      now,
      timeZone: "Asia/Karachi",
    });
    expect(report.agents[0]?.activeSeconds).toBe(1800);
    expect(report.charts.heatmap[23]?.activeSeconds).toBe(1800);
    expect(report.charts.dailyActive).toEqual([{ date: "2026-12-03", activeSeconds: 1800 }]);
  });

  it("splits an hour boundary in the shop timezone", () => {
    const hours = new Array<number>(24).fill(0);
    const days = new Map<string, number>();
    addActivity(Date.parse("2026-12-03T06:50:00.000Z"), Date.parse("2026-12-03T07:10:00.000Z"), "UTC", hours, days);
    expect(Math.floor(hours[6] / 1000)).toBe(600);
    expect(Math.floor(hours[7] / 1000)).toBe(600);

    const karachi = new Array<number>(24).fill(0);
    addActivity(Date.parse("2026-12-03T18:30:00.000Z"), Date.parse("2026-12-03T19:30:00.000Z"), "Asia/Karachi", karachi, new Map());
    expect(Math.floor(karachi[23] / 1000)).toBe(1800);
    expect(Math.floor(karachi[0] / 1000)).toBe(1800);
  });
});
