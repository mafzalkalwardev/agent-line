"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type AgentUser, type CallRecord } from "@/components/api";
import { CallResultBadge } from "@/components/ui/call-result-badge";
import { callDirectionLabel } from "@/lib/call-result";
import { formatFriendlyDateTime } from "@/lib/format-call-time";
import { ZERO_ANSWERED_DURATION_HELP, zeroAnsweredDurationReason } from "@/lib/call-duration";
import { formatTalk, talkSeconds } from "@/lib/stats";
import { verifiedTalkSeconds } from "@/lib/talk-time";
import { CallOutcomeEditor, RecordingActions } from "@/components/calls/call-outcome-editor";
import { PageHeader } from "@/components/ui/page-header";

const PAGE_SIZE = 25;

export function CallHistoryView({
  title,
  description,
  adminScope,
  customerId,
}: {
  title: string;
  description: string;
  adminScope: boolean;
  customerId?: string | null;
}) {
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [agents, setAgents] = useState<AgentUser[]>([]);
  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState("all");
  const [resultFilter, setResultFilter] = useState("all");
  const [agentFilter, setAgentFilter] = useState("all");
  const [dateFilter, setDateFilter] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const path = `/api/calls${customerId ? `?customerId=${encodeURIComponent(customerId)}` : ""}`;
      const result = await api<{ calls: CallRecord[] }>(path);
      if (id !== requestId.current) return;
      setCalls(result.calls);
      if (adminScope) {
        const roster = await api<{ agents: AgentUser[] }>("/api/admin/agents");
        if (id === requestId.current) setAgents(roster.agents);
      }
    } catch (reason) {
      if (id === requestId.current) setError(reason instanceof Error ? reason.message : "Call history could not be loaded.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [customerId, adminScope]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    return calls.filter((call) => {
      const matchesText =
        !query ||
        [call.customer?.name, call.remoteNumber, call.simNumber, call.agent?.displayName, call.note].some((v) =>
          v?.toLowerCase().includes(query.toLowerCase()),
        );
      const matchesDir = direction === "all" || call.direction === direction;
      const matchesAgent = agentFilter === "all" || String(call.agent?.id) === agentFilter;
      const matchesResult =
        resultFilter === "all" ||
        (resultFilter === "open" ? !call.endedAt : call.disposition === resultFilter);
      const matchesDate =
        !dateFilter || call.startedAt.slice(0, 10) === dateFilter;
      return matchesText && matchesDir && matchesAgent && matchesResult && matchesDate;
    });
  }, [calls, query, direction, agentFilter, resultFilter, dateFilter]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageSafe = Math.min(page, pageCount - 1);
  const slice = filtered.slice(pageSafe * PAGE_SIZE, pageSafe * PAGE_SIZE + PAGE_SIZE);
  const zeroAnsweredSample = useMemo(() => {
    const now = new Date();
  return calls.find(
      (call) => call.disposition === "answered" && talkSeconds(call.startedAt, call.endedAt, now) === 0,
    );
  }, [calls]);

  return (
    <div className="workspace-page stack">
      <PageHeader
        title={title}
        description={`${description} Showing up to 200 records from the server${adminScope ? ", paginated here." : "."}`}
        actions={
          <button type="button" onClick={() => void load()} disabled={loading}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        }
      />
      {adminScope ? (
        <p className="hint call-duration-note">
          {ZERO_ANSWERED_DURATION_HELP}
          {zeroAnsweredSample
            ? ` Example: call #${zeroAnsweredSample.id} — ${zeroAnsweredDurationReason(zeroAnsweredSample, new Date())}`
            : null}
        </p>
      ) : null}
      <div className={`history-filters history-filters-row ${adminScope ? "" : "history-filters-agent"}`}>
        <label className="stack">Search<input type="search" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} placeholder="Name, number, agent, or note" /></label>
        <label className="stack">Direction<select value={direction} onChange={(e) => { setDirection(e.target.value); setPage(0); }}><option value="all">All</option><option value="outbound">Outgoing</option><option value="inbound">Incoming</option></select></label>
        <label className="stack">Result<select value={resultFilter} onChange={(e) => { setResultFilter(e.target.value); setPage(0); }}><option value="all">Any</option><option value="answered">Answered</option><option value="no_answer">No answer</option><option value="callback">Call back</option><option value="order_confirmed">Order confirmed</option><option value="open">In progress</option></select></label>
        {adminScope ? (
          <>
            <label className="stack">Agent<select value={agentFilter} onChange={(e) => { setAgentFilter(e.target.value); setPage(0); }}><option value="all">All agents</option>{agents.map((a) => <option key={a.id} value={String(a.id)}>{a.displayName}</option>)}</select></label>
            <label className="stack">Date<input type="date" value={dateFilter} onChange={(e) => { setDateFilter(e.target.value); setPage(0); }} /></label>
          </>
        ) : null}
      </div>
      {error ? <div className="error-row"><p className="error" role="alert">{error}</p><button type="button" onClick={() => void load()}>Try again</button></div> : null}
      <div className="panel history-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Started</th>
              <th>Duration</th>
              {adminScope ? <th>Agent</th> : null}
              <th>Customer</th>
              <th>Direction</th>
              <th>SIM</th>
              <th>Result</th>
              <th>Outcome</th>
              <th>Note</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {slice.map((call) => (
              <tr key={call.id}>
                <td className="text-nowrap">{formatFriendlyDateTime(call.startedAt)}</td>
                <td title={call.talkSecondsVerified ? "Verified talk time" : "Unverified — no customer pickup timestamp"}>
                  {call.talkSecondsVerified
                    ? formatTalk(verifiedTalkSeconds(call.answeredAt ?? null, call.endedAt, new Date()))
                    : "Unverified"}
                </td>
                {adminScope ? <td className="text-nowrap">{call.agent?.displayName || "—"}</td> : null}
                <td className="text-nowrap">{call.customer?.name || call.remoteNumber}</td>
                <td className="text-nowrap">{callDirectionLabel(call.direction)}</td>
                <td className="text-nowrap">{call.simNumber || "—"}</td>
                <td><CallResultBadge disposition={call.disposition} endedAt={call.endedAt} /></td>
                <td>
                  <CallOutcomeEditor
                    call={call}
                    onSaved={(next) => setCalls((prev) => prev.map((row) => (row.id === next.id ? next : row)))}
                  />
                </td>
                <td>{call.note || "—"}</td>
                <td>
                  <RecordingActions call={call} />
                  {adminScope ? <AdminRowActions call={call} /> : <AgentRowActions call={call} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && calls.length === 0 ? <p className="empty-state">Loading…</p> : null}
        {!loading && filtered.length === 0 ? <p className="empty-state">No calls match.</p> : null}
      </div>
      {filtered.length > PAGE_SIZE ? (
        <nav className="pagination row" aria-label="Call history pages">
          <button type="button" disabled={pageSafe === 0} onClick={() => setPage((p) => p - 1)}>Previous</button>
          <span>Page {pageSafe + 1} of {pageCount} ({filtered.length} calls)</span>
          <button type="button" disabled={pageSafe >= pageCount - 1} onClick={() => setPage((p) => p + 1)}>Next</button>
        </nav>
      ) : null}
    </div>
  );
}

function AdminRowActions({ call }: { call: CallRecord }) {
  const mobile = encodeURIComponent(call.remoteNumber);
  return (
    <div className="row table-actions">
      <Link href={call.customer ? `/admin/customers?edit=${call.customer.id}` : `/admin/customers?mobile=${mobile}`}>Edit customer</Link>
    </div>
  );
}

function AgentRowActions({ call }: { call: CallRecord }) {
  const dial = encodeURIComponent(call.remoteNumber);
  return (
    <div className="table-actions table-actions-nowrap">
      <Link href={`/?dial=${dial}`}>Call again</Link>
      <Link href={call.customer ? `/customers?edit=${call.customer.id}` : `/customers?mobile=${dial}`}>Open record</Link>
    </div>
  );
}