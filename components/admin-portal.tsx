"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type CallRecord } from "./api";
import { formatTalk, talkSeconds, type CallSummary } from "@/lib/stats";

export function AdminPortal() {
  const [summary, setSummary] = useState<CallSummary | null>(null);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => new Date());
  const [retry, setRetry] = useState(0);
  const refreshLock = useRef(false);

  const load = useCallback(async () => {
    if (refreshLock.current) return;
    refreshLock.current = true;
    setLoading(true);
    setError("");
    try {
      const [nextSummary, nextCalls] = await Promise.all([
        api<CallSummary>("/api/admin/stats"),
        api<{ calls: CallRecord[] }>("/api/calls"),
      ]);
      setSummary(nextSummary);
      setCalls(nextCalls.calls);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Reports could not be loaded.");
    } finally {
      refreshLock.current = false;
      setLoading(false);
    }
  }, [retry]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <>
      <section className="panel stack admin-section" aria-labelledby="report-title">
        <div className="admin-title-row">
          <div><p className="eyebrow">Performance</p><h2 className="display" id="report-title">Call reports</h2></div>
          <button type="button" disabled={loading} onClick={() => setRetry((value) => value + 1)}>{loading ? "Refreshing…" : "Refresh reports"}</button>
        </div>
        <p className="hint">Today’s calls, talk time, and usage by line.</p>
        {error ? <div className="error" role="alert">{error}<button type="button" disabled={loading} onClick={() => setRetry((value) => value + 1)}>Try again</button></div> : null}
        {summary ? (
          <>
            <div className="stats">
              <Stat label="Calls today" value={String(summary.today.calls)} />
              <Stat label="Talk time today" value={formatTalk(summary.today.talkSeconds)} />
              <Stat label="Average call" value={formatTalk(summary.today.averageSeconds)} />
              <Stat label="Incoming" value={String(summary.today.inbound)} />
              <Stat label="Outgoing" value={String(summary.today.outbound)} />
              <Stat label="All-time talk" value={formatTalk(summary.all.talkSeconds)} />
            </div>
            <div className="chart-grid">
              <BarChart title="Calls by hour today" rows={summary.hours.map((hour) => ({ label: String(hour.hour), value: hour.calls }))} />
              <BarChart title="Talk time by line today" rows={summary.lines.map((line) => ({ label: String(line.slot), value: Math.round(line.talkSeconds / 60) }))} unit=" min" />
            </div>
          </>
        ) : loading ? <p className="empty-state">Loading reports…</p> : !error ? <p className="empty-state">No call report data yet.</p> : null}
      </section>

      <section className="panel stack admin-section" aria-labelledby="call-log-title">
        <div><p className="eyebrow">Team activity</p><h2 className="display" id="call-log-title">Recent calls</h2></div>
        {loading && calls.length === 0 ? <p className="empty-state">Loading call history…</p> : null}
        {!loading && calls.length === 0 && !error ? <p className="empty-state">No calls have been recorded yet.</p> : null}
        {calls.length > 0 ? (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Started</th><th>Agent</th><th>Customer</th><th>SIM</th><th>Direction</th><th>Duration</th><th>Result</th><th>Note</th></tr></thead>
              <tbody>
                {calls.map((call) => (
                  <tr key={call.id}>
                    <td>{formatWhen(call.startedAt)}</td>
                    <td>{call.agent?.displayName || "Unassigned"}</td>
                    <td>{call.customer?.name || call.remoteNumber}</td>
                    <td>{call.simNumber || "—"}</td>
                    <td>{call.direction === "inbound" ? "Incoming" : "Outgoing"}</td>
                    <td>{call.endedAt ? formatTalk(talkSeconds(call.startedAt, call.endedAt, now)) : `Open · ${formatTalk(talkSeconds(call.startedAt, null, now))}`}</td>
                    <td>{call.disposition || "In progress"}</td>
                    <td>{call.note || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <article className="stat"><p>{label}</p><strong className="display">{value}</strong></article>;
}

function BarChart({ title, rows, unit = "" }: { title: string; rows: { label: string; value: number }[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  const width = Math.max(rows.length * 28, 28);
  return (
    <figure className="chart-card">
      <figcaption className="display">{title}</figcaption>
      <svg role="img" aria-label={title} viewBox={`0 0 ${width} 128`} className="chart">
        {rows.map((row, index) => {
          const height = row.value === 0 ? 0 : Math.max(4, (row.value / max) * 88);
          return <g key={`${row.label}-${index}`}><rect x={index * 28 + 8} y={104 - height} width={12} height={height} rx={2} fill={row.value ? "#1b2a4a" : "#e6ebf2"} /><text x={index * 28 + 14} y={120} textAnchor="middle" fontSize="9" fill="#5c6b82">{row.label}</text></g>;
        })}
      </svg>
      <p className="muted chart-summary">{rows.map((row) => `${row.label}: ${row.value}${unit}`).join(" · ")}</p>
    </figure>
  );
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}
