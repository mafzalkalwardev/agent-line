"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type CallRecord } from "@/components/api";
import { useAgent } from "@/components/providers";
import { formatTalk, talkSeconds } from "@/lib/stats";

function outcome(call: CallRecord) {
  if (call.disposition === "no_answer") return "No answer";
  if (call.disposition === "order_confirmed") return "Order confirmed";
  if (call.disposition === "callback") return "Call back";
  if (call.disposition === "answered") return "Answered";
  return call.endedAt ? "Ended" : "In progress";
}

export default function HistoryPage() {
  const me = useAgent();
  const params = useSearchParams();
  const customerId = params?.get("customer") ?? null;
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState("all");
  const [resultFilter, setResultFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const result = await api<{ calls: CallRecord[] }>(`/api/calls${customerId ? `?customerId=${encodeURIComponent(customerId)}` : ""}`);
      if (id === requestId.current) setCalls(result.calls);
    } catch (reason) {
      if (id === requestId.current) setError(reason instanceof Error ? reason.message : "Call history could not be loaded.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [customerId, attempt]);

  useEffect(() => { void load(); }, [load]);

  const visible = useMemo(() => calls.filter((call) => {
    const matchesText = !query || [call.customer?.name, call.remoteNumber, call.simNumber, call.agent?.displayName, call.note]
      .some((value) => value?.toLowerCase().includes(query.toLowerCase()));
    return matchesText && (direction === "all" || call.direction === direction) && (resultFilter === "all" || (resultFilter === "open" ? !call.endedAt : call.disposition === resultFilter));
  }), [calls, direction, query, resultFilter]);

  return (
    <main className="desk history-page" style={{ gridTemplateColumns: "minmax(0, 1fr)" }}>
      <section className="panel">
        <div className="section-head"><div><h1 className="display">{me.role === "admin" ? "Call history · all agents" : "Your call history"}</h1><p className="hint">{customerId ? "Calls for this customer." : "Search, filter, and review recent calls."} Up to 200 records.</p></div><button type="button" onClick={() => setAttempt((count) => count + 1)} disabled={loading}>{loading ? "Refreshing…" : "Refresh"}</button></div>
        <div className="history-filters">
          <label className="stack">Search<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Customer, number, agent, note" /></label>
          <label className="stack">Direction<select value={direction} onChange={(event) => setDirection(event.target.value)}><option value="all">All calls</option><option value="outbound">Outgoing</option><option value="inbound">Incoming</option></select></label>
          <label className="stack">Result<select value={resultFilter} onChange={(event) => setResultFilter(event.target.value)}><option value="all">Any result</option><option value="answered">Answered</option><option value="order_confirmed">Order confirmed</option><option value="callback">Call back</option><option value="no_answer">No answer</option><option value="open">In progress</option></select></label>
        </div>
        {error ? <div className="error-row"><p className="error" role="alert">{error}</p><button type="button" onClick={() => setAttempt((count) => count + 1)}>Try again</button></div> : null}
        <div className="history-table-wrap">
          <table>
            <thead><tr><th>Started</th><th>Duration</th>{me.role === "admin" ? <th>Agent</th> : null}<th>Customer</th><th>Direction</th><th>SIM line</th><th>Result</th><th>Note</th></tr></thead>
            <tbody>{visible.map((call) => <tr key={call.id}>
              <td>{new Date(call.startedAt).toLocaleString()}</td>
              <td>{formatTalk(talkSeconds(call.startedAt, call.endedAt, new Date()))}</td>
              {me.role === "admin" ? <td>{call.agent?.displayName || "—"}</td> : null}
              <td>{call.customer ? <Link href={`/?customer=${call.customer.id}`}>{call.customer.name}</Link> : call.remoteNumber}</td>
              <td>{call.direction === "inbound" ? "Incoming" : "Outgoing"}</td><td>{call.simNumber || "—"}</td><td><span className={`result-tag ${call.endedAt ? "" : "open"}`}>{outcome(call)}</span></td><td>{call.note || "—"}</td>
            </tr>)}</tbody>
          </table>
          {loading && calls.length === 0 ? <p className="empty-state">Loading call history…</p> : null}
          {!loading && !error && visible.length === 0 ? <p className="empty-state">{calls.length ? "No calls match these filters." : "No calls have been recorded yet."}</p> : null}
        </div>
      </section>
    </main>
  );
}
