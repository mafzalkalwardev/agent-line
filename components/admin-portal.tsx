"use client";

import { useEffect, useState } from "react";
import { api, type CallRecord } from "./api";
import { formatTalk, talkSeconds, type CallSummary } from "@/lib/stats";

export function AdminPortal({ revision }: { revision: number }) {
  const [summary, setSummary] = useState<CallSummary | null>(null);
  const [calls, setCalls] = useState<CallRecord[]>([]);

  function load() {
    void api<CallSummary>("/api/admin/stats").then(setSummary);
    void api<{ calls: CallRecord[] }>("/api/calls").then((result) => setCalls(result.calls));
  }

  useEffect(() => {
    load();
  }, [revision]);

  const now = new Date();

  return (
    <>
      <section className="panel stack">
        <h1 className="display">Reports</h1>
        <p>Today’s calls, talk time, and the history of every person.</p>
        {summary ? (
          <div className="stats">
            <Stat label="Calls today" value={String(summary.today.calls)} />
            <Stat label="Talk time today" value={formatTalk(summary.today.talkSeconds)} />
            <Stat label="Average talk time" value={formatTalk(summary.today.averageSeconds)} />
            <Stat label="Inbound today" value={String(summary.today.inbound)} />
            <Stat label="Outbound today" value={String(summary.today.outbound)} />
            <Stat label="All talk time" value={formatTalk(summary.all.talkSeconds)} />
          </div>
        ) : null}
        {summary ? (
          <div className="chart-grid">
            <BarChart
              title="Calls by hour today"
              rows={summary.hours.map((hour) => ({ label: String(hour.hour), value: hour.calls }))}
            />
            <BarChart
              title="Talk time by line today"
              rows={summary.lines.map((line) => ({ label: String(line.slot), value: Math.round(line.talkSeconds / 60) }))}
              unit="min"
            />
          </div>
        ) : null}
      </section>

      <section className="panel stack">
        <div className="row">
          <h2 className="display">Every agent</h2>
          <button type="button" onClick={load}>
            Refresh
          </button>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Started</th>
                <th>Ended</th>
                <th>Talk time</th>
                <th>Agent</th>
                <th>Number</th>
                <th>SIM</th>
                <th>Direction</th>
                <th>Disposition</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {calls.map((call) => (
                <tr key={call.id}>
                  <td>{formatWhen(call.startedAt)}</td>
                  <td>{call.endedAt ? formatWhen(call.endedAt) : "Still open"}</td>
                  <td>{formatTalk(talkSeconds(call.startedAt, call.endedAt, now))}</td>
                  <td>{call.agent?.displayName || "—"}</td>
                  <td>{call.customer?.name || call.remoteNumber}</td>
                  <td>{call.simNumber || "—"}</td>
                  <td>{call.direction}</td>
                  <td>{call.disposition || "—"}</td>
                  <td>{call.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <article className="stat">
      <p>{label}</p>
      <strong className="display">{value}</strong>
    </article>
  );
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
          return (
            <g key={`${row.label}-${index}`}>
              <rect x={index * 28 + 8} y={104 - height} width={12} height={height} rx={2} fill={row.value ? "#1b2a4a" : "#e6ebf2"} />
              <text x={index * 28 + 14} y={120} textAnchor="middle" fontSize="9" fill="#5c6b82">
                {row.label}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="muted">
        {rows.map((row) => `${row.label}: ${row.value}${unit}`).join(" · ")}
      </p>
    </figure>
  );
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString();
}
