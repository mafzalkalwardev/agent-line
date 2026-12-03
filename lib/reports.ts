import type { CallRow } from "./schema";
import { inferCallStatusFromLegacy } from "./call-status";
import { verifiedTalkSeconds } from "./talk-time";
import type { ReportRange } from "./report-ranges";

export interface AgentReportRow {
  agentId: number | null;
  agentName: string;
  total: number;
  incoming: number;
  outgoing: number;
  answered: number;
  noAnswer: number;
  failed: number;
  talkSeconds: number;
  averageTalkSeconds: number;
  answerRate: number;
  outcomeConfirmed: number;
  outcomeOnHold: number;
  outcomeCancelled: number;
  outcomeNotSet: number;
}

export interface CallReportPayload {
  range: ReportRange;
  agents: AgentReportRow[];
  totals: AgentReportRow;
}

export function buildCallReport(
  rows: CallRow[],
  agentNames: Map<number, string>,
  range: ReportRange,
  now: Date,
  filterAgentId?: number | null,
): CallReportPayload {
  const filtered = rows.filter((row) => {
    if (filterAgentId !== undefined && filterAgentId !== null && row.agentId !== filterAgentId) return false;
    return inRange(row.startedAt, range);
  });

  const byAgent = new Map<number | null, AgentReportRow>();

  for (const call of filtered) {
    const agentId = call.agentId;
    const agentName = agentId ? agentNames.get(agentId) ?? `Agent ${agentId}` : "Unassigned";
    const bucket = byAgent.get(agentId) ?? emptyRow(agentId, agentName);
    bucket.total += 1;
    if (call.direction === "inbound") bucket.incoming += 1;
    else bucket.outgoing += 1;

    const status = call.callStatus ?? inferCallStatusFromLegacy(call.disposition, call.endedAt);
    if (status === "answered") bucket.answered += 1;
    else if (status === "no_answer") bucket.noAnswer += 1;
    else if (status === "busy" || status === "cancelled") bucket.noAnswer += 1;
    else if (call.endedAt) bucket.failed += 1;

    if (call.talkSecondsVerified) {
      const seconds = verifiedTalkSeconds(call.answeredAt, call.endedAt, now);
      bucket.talkSeconds += seconds;
    }

    if (call.outcome === "confirmed") bucket.outcomeConfirmed += 1;
    else if (call.outcome === "on_hold") bucket.outcomeOnHold += 1;
    else if (call.outcome === "cancelled") bucket.outcomeCancelled += 1;
    else if (call.endedAt) bucket.outcomeNotSet += 1;

    byAgent.set(agentId, bucket);
  }

  for (const row of byAgent.values()) {
    row.averageTalkSeconds = row.answered ? Math.round(row.talkSeconds / row.answered) : 0;
    row.answerRate = row.total ? Math.round((row.answered / row.total) * 1000) / 10 : 0;
  }

  const agents = [...byAgent.values()].sort((a, b) => a.agentName.localeCompare(b.agentName));
  const totals = agents.reduce((acc, row) => mergeRows(acc, row), emptyRow(null, "All agents"));

  return { range, agents, totals };
}

function inRange(startedAt: string, range: ReportRange): boolean {
  if (!range.fromUtc && !range.toUtc) return true;
  const t = Date.parse(startedAt);
  if (Number.isNaN(t)) return false;
  if (range.fromUtc && t < Date.parse(range.fromUtc)) return false;
  if (range.toUtc && t >= Date.parse(range.toUtc)) return false;
  return true;
}

function emptyRow(agentId: number | null, agentName: string): AgentReportRow {
  return {
    agentId,
    agentName,
    total: 0,
    incoming: 0,
    outgoing: 0,
    answered: 0,
    noAnswer: 0,
    failed: 0,
    talkSeconds: 0,
    averageTalkSeconds: 0,
    answerRate: 0,
    outcomeConfirmed: 0,
    outcomeOnHold: 0,
    outcomeCancelled: 0,
    outcomeNotSet: 0,
  };
}

function mergeRows(a: AgentReportRow, b: AgentReportRow): AgentReportRow {
  const merged = {
    ...a,
    total: a.total + b.total,
    incoming: a.incoming + b.incoming,
    outgoing: a.outgoing + b.outgoing,
    answered: a.answered + b.answered,
    noAnswer: a.noAnswer + b.noAnswer,
    failed: a.failed + b.failed,
    talkSeconds: a.talkSeconds + b.talkSeconds,
    outcomeConfirmed: a.outcomeConfirmed + b.outcomeConfirmed,
    outcomeOnHold: a.outcomeOnHold + b.outcomeOnHold,
    outcomeCancelled: a.outcomeCancelled + b.outcomeCancelled,
    outcomeNotSet: a.outcomeNotSet + b.outcomeNotSet,
  };
  merged.averageTalkSeconds = merged.answered ? Math.round(merged.talkSeconds / merged.answered) : 0;
  merged.answerRate = merged.total ? Math.round((merged.answered / merged.total) * 1000) / 10 : 0;
  return merged;
}

export function reportToCsv(payload: CallReportPayload): string {
  const header = [
    "agent",
    "total",
    "incoming",
    "outgoing",
    "answered",
    "no_answer",
    "failed",
    "talk_seconds",
    "avg_talk_seconds",
    "answer_rate_pct",
    "outcome_confirmed",
    "outcome_on_hold",
    "outcome_cancelled",
    "outcome_not_set",
  ];
  const lines = [header.join(",")];
  for (const row of [...payload.agents, payload.totals]) {
    lines.push(
      [
        csvCell(row.agentName),
        row.total,
        row.incoming,
        row.outgoing,
        row.answered,
        row.noAnswer,
        row.failed,
        row.talkSeconds,
        row.averageTalkSeconds,
        row.answerRate,
        row.outcomeConfirmed,
        row.outcomeOnHold,
        row.outcomeCancelled,
        row.outcomeNotSet,
      ].join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}

function csvCell(value: string): string {
  if (value.includes(",") || value.includes('"')) return `"${value.replace(/"/g, '""')}"`;
  return value;
}