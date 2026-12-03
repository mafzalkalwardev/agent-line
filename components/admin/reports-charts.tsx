"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { formatTalk, type CallSummary } from "@/lib/stats";

export function ReportsCharts() {
  const [summary, setSummary] = useState<CallSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const refreshLock = useRef(false);

  const load = useCallback(async () => {
    if (refreshLock.current) return;
    refreshLock.current = true;
    setLoading(true);
    setError("");
    try {
      setSummary(await api<CallSummary>("/api/admin/stats"));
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

  if (loading && !summary) return <p className="empty-state">Loading reports…</p>;
  if (error) {
    return (
      <div className="error-row">
        <p className="error" role="alert">{error}</p>
        <button type="button" onClick={() => setRetry((v) => v + 1)}>Try again</button>
      </div>
    );
  }
  if (!summary) return <p className="empty-state">No call report data yet.</p>;

  return (
    <div className="stack admin-reports">
      <div className="stats">
        <Stat label="Calls today" value={String(summary.today.calls)} />
        <Stat label="Talk time today" value={formatTalk(summary.today.talkSeconds)} />
        <Stat label="Average call" value={formatTalk(summary.today.averageSeconds)} />
        <Stat label="Incoming" value={String(summary.today.inbound)} />
        <Stat label="Outgoing" value={String(summary.today.outbound)} />
        <Stat label="All-time talk" value={formatTalk(summary.all.talkSeconds)} />
      </div>
      <div className="chart-grid">
        <BarChart
          title="Calls by hour today"
          rows={summary.hours.map((hour) => ({
            label: formatHour(hour.hour),
            value: hour.calls,
            tip: `${hour.calls} call${hour.calls === 1 ? "" : "s"}`,
          }))}
        />
        <BarChart
          title="Talk time by line today"
          rows={summary.lines.map((line) => ({
            label: `L${line.slot}`,
            value: Math.round(line.talkSeconds / 60),
            tip: `${formatTalk(line.talkSeconds)} on line ${line.slot}`,
          }))}
          unit=" min"
        />
      </div>
    </div>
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

function formatHour(hour: number): string {
  const h = hour % 12 || 12;
  const suffix = hour < 12 ? "a" : "p";
  return `${h}${suffix}`;
}

function BarChart({
  title,
  rows,
  unit = "",
}: {
  title: string;
  rows: { label: string; value: number; tip: string }[];
  unit?: string;
}) {
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const max = Math.max(1, ...rows.map((row) => row.value));
  const width = Math.max(rows.length * 32, 120) + 36;
  const plotTop = 16;
  const plotHeight = 96;
  const plotBottom = plotTop + plotHeight;
  const ticks = [max, Math.round(max / 2), 0];
  return (
    <figure className="chart-card">
      <figcaption className="display">{title}</figcaption>
      {total === 0 ? (
        <p className="empty-state chart-empty">No activity in this period yet. Charts fill in after the first calls today.</p>
      ) : (
        <svg role="img" aria-label={title} viewBox={`0 0 ${width} 150`} className="chart chart-with-axis">
          {ticks.map((tick, i) => {
            const y = plotBottom - (tick / max) * plotHeight;
            return (
              <g key={`tick-${tick}-${i}`}>
                <line x1={28} x2={width - 4} y1={y} y2={y} className="chart-grid-line" />
                <text x={24} y={y + 4} textAnchor="end" className="chart-axis">
                  {tick}
                  {unit}
                </text>
              </g>
            );
          })}
          {rows.map((row, index) => {
            const height = row.value === 0 ? 0 : Math.max(4, (row.value / max) * plotHeight);
            const barX = index * 32 + 32;
            return (
              <g key={`${row.label}-${index}`} className="chart-bar-group">
                <title>{row.tip}</title>
                <rect
                  x={barX}
                  y={plotBottom - height}
                  width={16}
                  height={height}
                  rx={3}
                  className="chart-bar"
                />
                <text x={barX + 8} y={plotBottom + 18} textAnchor="middle" className="chart-label">
                  {row.label}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </figure>
  );
}