"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type AgentUser } from "../api";
import { formatDeskClock } from "@/lib/desk-activity";
import type { DeskLiveRow, DeskReportPayload, DeskSessionReport } from "@/lib/desk-report";
import { formatTalk } from "@/lib/stats";

const RANGES = [
  ["today", "Today"],
  ["yesterday", "Yesterday"],
  ["this_week", "This week"],
  ["this_month", "This month"],
  ["all_time", "All time"],
  ["custom", "Custom"],
] as const;

const STATE_LABEL = {
  active: "Active",
  idle: "Idle",
  on_call: "On call",
  offline: "Offline",
} as const;

export function DeskReportPage() {
  const [report, setReport] = useState<DeskReportPayload | null>(null);
  const [live, setLive] = useState<DeskLiveRow[]>([]);
  const [liveZone, setLiveZone] = useState("Asia/Karachi");
  const [agents, setAgents] = useState<AgentUser[]>([]);
  const [range, setRange] = useState<(typeof RANGES)[number][0]>("today");
  const [agentId, setAgentId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [openSession, setOpenSession] = useState<number | null>(null);
  const refreshLock = useRef(false);

  const query = useCallback(() => {
    const params = new URLSearchParams({ range });
    if (agentId) params.set("agentId", agentId);
    if (range === "custom") {
      if (from) params.set("from", from);
      if (to) params.set("to", to);
    }
    return `/api/admin/desk-report?${params}`;
  }, [range, agentId, from, to]);

  const load = useCallback(async () => {
    if (refreshLock.current) return;
    refreshLock.current = true;
    setLoading(true);
    setError("");
    try {
      const [payload, roster] = await Promise.all([
        api<DeskReportPayload>(query()),
        api<{ agents: AgentUser[] }>("/api/admin/agents"),
      ]);
      setReport(payload);
      setAgents(roster.agents);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Desk time could not be loaded.");
    } finally {
      refreshLock.current = false;
      setLoading(false);
    }
  }, [query]);

  const loadLive = useCallback(async () => {
    try {
      const payload = await api<{ timeZone: string; agents: DeskLiveRow[] }>("/api/admin/desk-live");
      setLive(payload.agents);
      setLiveZone(payload.timeZone);
    } catch {
      // The report table still loads if the live board fails once.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    void loadLive();
    const id = window.setInterval(() => void loadLive(), 15000);
    return () => window.clearInterval(id);
  }, [loadLive]);

  const csvUrl = `${query()}&format=csv`;

  return (
    <div className="stack admin-reports">
      <section className="panel stack" aria-label="Who is on the desk">
        <h2 className="display">On the desk now</h2>
        {live.length === 0 ? <p className="empty-state">No agents yet.</p> : (
          <div className="panel history-table-wrap">
            <table className="admin-table desk-report-table">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>State</th>
                  <th>Today</th>
                  <th>Signed in</th>
                </tr>
              </thead>
              <tbody>
                {live.map((row) => (
                  <tr key={row.userId}>
                    <td>{row.displayName}</td>
                    <td>{STATE_LABEL[row.state]}</td>
                    <td>{formatDeskClock(row.todayActiveSeconds)}</td>
                    <td>{row.online ? formatWhen(row.loginAt, liveZone) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="row history-filters">
        <label className="stack">
          Range
          <select value={range} onChange={(event) => setRange(event.target.value as (typeof RANGES)[number][0])}>
            {RANGES.map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label className="stack">
          Agent
          <select value={agentId} onChange={(event) => setAgentId(event.target.value)}>
            <option value="">All agents</option>
            {agents.map((agent) => (
              <option key={agent.id} value={String(agent.id)}>{agent.displayName}</option>
            ))}
          </select>
        </label>
        {range === "custom" ? (
          <>
            <label className="stack">From<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
            <label className="stack">To<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
          </>
        ) : null}
        <button type="button" onClick={() => void load()} disabled={loading}>Refresh</button>
        <a className="button-link" href={csvUrl}>Export CSV</a>
      </div>

      {loading && !report ? <p className="empty-state">Loading desk time…</p> : null}
      {error ? (
        <div className="error-row">
          <p className="error" role="alert">{error}</p>
          <button type="button" onClick={() => void load()}>Try again</button>
        </div>
      ) : null}

      {report ? (
        <>
          <p className="hint">{report.range.label} · {report.timeZone} · times are counted from server heartbeats</p>
          <div className="stats">
            <Stat label="On desk" value={formatTalk(report.totals.onDeskSeconds)} />
            <Stat label="Active" value={formatTalk(report.totals.activeSeconds)} />
            <Stat label="Idle" value={formatTalk(report.totals.idleSeconds)} />
            <Stat label="Idle periods" value={String(report.totals.idlePeriods)} />
            <Stat label="Calls made" value={String(report.totals.callsMade)} />
            <Stat label="Answered" value={String(report.totals.answered)} />
            <Stat label="Missed" value={String(report.totals.missed)} />
            <Stat label="Talk time" value={formatTalk(report.totals.talkSeconds)} />
            <Stat label="Avg call" value={formatTalk(report.totals.averageCallSeconds)} />
            <Stat label="Recordings" value={String(report.totals.recordings)} />
          </div>
          <div className="chart-grid">
            <StackedTime rows={report.charts.activeVsIdle} />
            <DailyLine points={report.charts.dailyActive} />
            <CallsBar rows={report.charts.callsByUser} />
            <OutcomeBar rows={report.charts.outcomes} />
            <Heatmap cells={report.charts.heatmap} />
          </div>
          <div className="panel history-table-wrap">
            <table className="admin-table desk-report-table">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th>Sessions</th>
                  <th>On desk</th>
                  <th>Active</th>
                  <th>Idle</th>
                  <th>Idle periods</th>
                  <th>Made</th>
                  <th>Answered</th>
                  <th>Missed</th>
                  <th>Talk</th>
                  <th>Avg call</th>
                  <th>Confirmed</th>
                  <th>On hold</th>
                  <th>Cancelled</th>
                  <th>Not set</th>
                  <th>Recordings</th>
                </tr>
              </thead>
              <tbody>
                {[...report.agents, report.totals].map((row) => (
                  <tr key={`${row.agentId}-${row.agentName}`}>
                    <td>{row.agentName}</td>
                    <td>{row.sessions}</td>
                    <td>{formatTalk(row.onDeskSeconds)}</td>
                    <td>{formatTalk(row.activeSeconds)}</td>
                    <td>{formatTalk(row.idleSeconds)}</td>
                    <td>{row.idlePeriods}</td>
                    <td>{row.callsMade}</td>
                    <td>{row.answered}</td>
                    <td>{row.missed}</td>
                    <td>{formatTalk(row.talkSeconds)}</td>
                    <td>{formatTalk(row.averageCallSeconds)}</td>
                    <td>{row.outcomeConfirmed}</td>
                    <td>{row.outcomeOnHold}</td>
                    <td>{row.outcomeCancelled}</td>
                    <td>{row.outcomeNotSet}</td>
                    <td>{row.recordings}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <section className="stack" aria-label="Session timeline">
            <h2 className="display">Sessions</h2>
            {report.sessions.length === 0 ? <p className="empty-state">No desk sessions in this range.</p> : (
              <div className="panel history-table-wrap">
                <table className="admin-table desk-report-table">
                  <thead>
                    <tr>
                      <th>Agent</th>
                      <th>Signed in</th>
                      <th>Signed out</th>
                      <th>Active</th>
                      <th>Idle</th>
                      <th>Idle periods</th>
                      <th>Ended</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.sessions.map((session) => (
                      <SessionRows
                        key={session.id}
                        session={session}
                        timeZone={report.timeZone}
                        open={openSession === session.id}
                        onToggle={() => setOpenSession((current) => current === session.id ? null : session.id)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}

function SessionRows({
  session,
  timeZone,
  open,
  onToggle,
}: {
  session: DeskSessionReport;
  timeZone: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <tr>
        <td>{session.agentName}</td>
        <td>{formatWhen(session.loginAt, timeZone)}</td>
        <td>{session.logoutAt ? formatWhen(session.logoutAt, timeZone) : "Still on"}</td>
        <td>{formatTalk(session.activeSeconds)}</td>
        <td>{formatTalk(session.idleSeconds)}</td>
        <td>{session.idlePeriods}</td>
        <td>{closeLabel(session.closeReason)}</td>
        <td>
          <button type="button" onClick={onToggle} aria-expanded={open}>
            {open ? "Hide timeline" : "Timeline"}
          </button>
        </td>
      </tr>
      {open ? (
        <tr>
          <td colSpan={8}>
            <ol className="desk-timeline">
              {session.timeline.map((entry, index) => (
                <li key={`${entry.startedAt}-${index}`}>
                  <span>{entry.type === "active" ? "Active" : "Idle"}</span>
                  <span>{formatWhen(entry.startedAt, timeZone)} – {formatWhen(entry.endedAt, timeZone)}</span>
                  <span>{formatTalk(entry.seconds)}</span>
                </li>
              ))}
            </ol>
          </td>
        </tr>
      ) : null}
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

function StackedTime({ rows }: { rows: DeskReportPayload["charts"]["activeVsIdle"] }) {
  const max = Math.max(1, ...rows.map((row) => row.activeSeconds + row.idleSeconds));
  const width = Math.max(rows.length * 64, 64);
  return (
    <figure className="chart-card">
      <figcaption className="display">Active and idle</figcaption>
      <svg role="img" aria-label="Active and idle time per agent" viewBox={`0 0 ${width} 160`} className="chart">
        {rows.map((row, index) => {
          const total = row.activeSeconds + row.idleSeconds;
          const height = total === 0 ? 0 : Math.max(4, (total / max) * 110);
          const activeHeight = total === 0 ? 0 : (row.activeSeconds / total) * height;
          const idleHeight = height - activeHeight;
          const x = index * 64 + 18;
          return (
            <g key={`${row.agentId}-${row.agentName}`}>
              <rect x={x} y={124 - activeHeight - idleHeight} width={22} height={idleHeight} fill="var(--lamp)" />
              <rect x={x} y={124 - activeHeight} width={22} height={activeHeight} fill="var(--accent)" />
              <text x={x + 11} y={146} textAnchor="middle" fontSize="9" fill="var(--muted)">{shortName(row.agentName)}</text>
            </g>
          );
        })}
      </svg>
      <p className="hint">Blue is active. Amber is idle.</p>
    </figure>
  );
}

function DailyLine({ points }: { points: DeskReportPayload["charts"]["dailyActive"] }) {
  const width = 320;
  const max = Math.max(1, ...points.map((point) => point.activeSeconds));
  const step = points.length > 1 ? (width - 28) / (points.length - 1) : 0;
  const coords = points.map((point, index) => {
    const x = 14 + index * step;
    const y = 18 + (1 - point.activeSeconds / max) * 100;
    return `${x},${y}`;
  });
  return (
    <figure className="chart-card">
      <figcaption className="display">Active time by day</figcaption>
      <svg role="img" aria-label="Daily active time" viewBox={`0 0 ${width} 150`} className="chart">
        {points.length > 0 ? <polyline fill="none" stroke="var(--accent)" strokeWidth="2" points={coords.join(" ")} /> : null}
        {points.map((point, index) => {
          const x = 14 + index * step;
          const y = 18 + (1 - point.activeSeconds / max) * 100;
          return <circle key={point.date} cx={x} cy={y} r="3" fill="var(--accent)" />;
        })}
      </svg>
      <p className="hint">{points.length === 0 ? "No active time in this range." : points.map((point) => `${point.date.slice(5)} ${formatTalk(point.activeSeconds)}`).join(" · ")}</p>
    </figure>
  );
}

function CallsBar({ rows }: { rows: DeskReportPayload["charts"]["callsByUser"] }) {
  const max = Math.max(1, ...rows.map((row) => Math.max(row.made, row.answered, row.missed)));
  const width = Math.max(rows.length * 72, 72);
  return (
    <figure className="chart-card">
      <figcaption className="display">Calls</figcaption>
      <svg role="img" aria-label="Calls made, answered, and missed per agent" viewBox={`0 0 ${width} 160`} className="chart">
        {rows.map((row, index) => {
          const x = index * 72 + 10;
          return (
            <g key={row.agentName}>
              <Bar x={x} value={row.made} max={max} fill="var(--muted)" />
              <Bar x={x + 16} value={row.answered} max={max} fill="var(--accent)" />
              <Bar x={x + 32} value={row.missed} max={max} fill="var(--lamp)" />
              <text x={x + 24} y={146} textAnchor="middle" fontSize="9" fill="var(--muted)">{shortName(row.agentName)}</text>
            </g>
          );
        })}
      </svg>
      <p className="hint">{rows.some((row) => row.made || row.answered || row.missed) ? "Gray is made, blue is answered, amber is missed." : "No calls in this range."}</p>
    </figure>
  );
}

function OutcomeBar({ rows }: { rows: DeskReportPayload["charts"]["outcomes"] }) {
  const max = Math.max(1, ...rows.map((row) => row.count));
  return (
    <figure className="chart-card">
      <figcaption className="display">Outcomes</figcaption>
      <svg role="img" aria-label="Call outcomes" viewBox="0 0 280 150" className="chart">
        {rows.map((row, index) => {
          const width = row.count === 0 ? 0 : Math.max(4, (row.count / max) * 150);
          return (
            <g key={row.key}>
              <text x="0" y={22 + index * 28} fontSize="11" fill="var(--muted)">{row.label}</text>
              <rect x="88" y={10 + index * 28} width={width} height="14" rx="2" fill="var(--accent)" />
              <text x={96 + width} y={22 + index * 28} fontSize="11" fill="var(--ink)">{row.count}</text>
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function Heatmap({ cells }: { cells: DeskReportPayload["charts"]["heatmap"] }) {
  const max = Math.max(1, ...cells.map((cell) => cell.activeSeconds));
  return (
    <figure className="chart-card desk-chart-wide">
      <figcaption className="display">Active time by hour</figcaption>
      <div className="desk-heatmap" role="img" aria-label="Active time for each hour of the shop day">
        {cells.map((cell) => (
          <div
            key={cell.hour}
            className="desk-heat-cell"
            style={{ background: `color-mix(in srgb, var(--accent) ${Math.round((cell.activeSeconds / max) * 100)}%, var(--paper-deep))` }}
            title={`${String(cell.hour).padStart(2, "0")}:00 · ${formatTalk(cell.activeSeconds)}`}
          >
            <span>{cell.hour}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

function Bar({ x, value, max, fill }: { x: number; value: number; max: number; fill: string }) {
  const height = value === 0 ? 0 : Math.max(4, (value / max) * 100);
  return <rect x={x} y={124 - height} width="12" height={height} rx="2" fill={fill} />;
}

function shortName(name: string): string {
  return name.length > 8 ? `${name.slice(0, 7)}…` : name;
}

function formatWhen(iso: string | null, timeZone: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function closeLabel(reason: string | null): string {
  if (reason === "logout") return "Signed out";
  if (reason === "tab_closed") return "Tab closed";
  if (reason === "heartbeat_gap") return "Left";
  if (!reason) return "Open";
  return reason;
}
