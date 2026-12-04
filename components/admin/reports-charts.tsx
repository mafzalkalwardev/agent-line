"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type AgentUser } from "../api";
import { formatTalk } from "@/lib/stats";
import type { CallReportPayload } from "@/lib/reports";

const RANGES = [
  ["today", "Today"],
  ["yesterday", "Yesterday"],
  ["this_week", "This week"],
  ["this_month", "This month"],
  ["all_time", "All time"],
  ["custom", "Custom"],
] as const;

export function ReportsCharts() {
  const [report, setReport] = useState<CallReportPayload | null>(null);
  const [agents, setAgents] = useState<AgentUser[]>([]);
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("today");
  const [agentId, setAgentId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refreshLock = useRef(false);

  const query = useCallback(() => {
    const params = new URLSearchParams({ range });
    if (agentId) params.set("agentId", agentId);
    if (range === "custom") {
      if (from) params.set("from", from);
      if (to) params.set("to", to);
    }
    return `/api/admin/reports?${params}`;
  }, [range, agentId, from, to]);

  const load = useCallback(async () => {
    if (refreshLock.current) return;
    refreshLock.current = true;
    setLoading(true);
    setError("");
    try {
      const [payload, roster] = await Promise.all([
        api<CallReportPayload>(query()),
        api<{ agents: AgentUser[] }>("/api/admin/agents"),
      ]);
      setReport(payload);
      setAgents(roster.agents);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Reports could not be loaded.");
    } finally {
      refreshLock.current = false;
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  const csvUrl = `${query()}&format=csv`;

  if (loading && !report) return <p className="empty-state">Loading reports…</p>;
  if (error) {
    return (
      <div className="error-row">
        <p className="error" role="alert">{error}</p>
        <button type="button" onClick={() => void load()}>Try again</button>
      </div>
    );
  }
  if (!report) return <p className="empty-state">No call report data yet.</p>;

  const rows = agentId ? report.agents : [...report.agents, report.totals];

  return (
    <div className="stack admin-reports">
      <div className="row history-filters">
        <label className="stack">
          Range
          <select value={range} onChange={(e) => setRange(e.target.value as (typeof RANGES)[number][0])}>
            {RANGES.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="stack">
          Agent
          <select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
            <option value="">All agents</option>
            {agents.map((a) => (
              <option key={a.id} value={String(a.id)}>{a.displayName}</option>
            ))}
          </select>
        </label>
        {range === "custom" ? (
          <>
            <label className="stack">From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
            <label className="stack">To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </>
        ) : null}
        <button type="button" onClick={() => void load()} disabled={loading}>Refresh</button>
        <a className="button-link" href={csvUrl}>Export CSV</a>
      </div>
      <p className="hint">{report.range.label} · shop local time · all records (not the 200-row history cap)</p>
      <div className="panel history-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Agent</th>
              <th>Total</th>
              <th>In</th>
              <th>Out</th>
              <th>Answered</th>
              <th>No answer</th>
              <th>Failed</th>
              <th>Talk</th>
              <th>Avg talk</th>
              <th>Answer %</th>
              <th>Confirmed</th>
              <th>On hold</th>
              <th>Cancelled</th>
              <th>Not set</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.agentId}-${row.agentName}`}>
                <td>{row.agentName}</td>
                <td>{row.total}</td>
                <td>{row.incoming}</td>
                <td>{row.outgoing}</td>
                <td>{row.answered}</td>
                <td>{row.noAnswer}</td>
                <td>{row.failed}</td>
                <td>{formatTalk(row.talkSeconds)}</td>
                <td>{formatTalk(row.averageTalkSeconds)}</td>
                <td>{row.answerRate}%</td>
                <td>{row.outcomeConfirmed}</td>
                <td>{row.outcomeOnHold}</td>
                <td>{row.outcomeCancelled}</td>
                <td>{row.outcomeNotSet}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}