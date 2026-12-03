"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/components/api";
import { formatTalk } from "@/lib/stats";
import type { CallReportPayload } from "@/lib/reports";
import { PageHeader } from "@/components/ui/page-header";

export default function AgentReportsPage() {
  const [report, setReport] = useState<CallReportPayload | null>(null);
  const [range, setRange] = useState("today");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setReport(await api<CallReportPayload>(`/api/agent/reports?range=${encodeURIComponent(range)}`));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load your summary.");
    }
  }, [range]);

  useEffect(() => {
    void load();
  }, [load]);

  const row = report?.agents[0];

  return (
    <div className="workspace-page stack">
      <PageHeader title="My call summary" description="Your totals only — enforced on the server." />
      <label className="stack" style={{ maxWidth: 240 }}>
        Range
        <select value={range} onChange={(e) => setRange(e.target.value)}>
          <option value="today">Today</option>
          <option value="yesterday">Yesterday</option>
          <option value="this_week">This week</option>
          <option value="this_month">This month</option>
          <option value="all_time">All time</option>
        </select>
      </label>
      {error ? <p className="error" role="alert">{error}</p> : null}
      {row ? (
        <div className="stats">
          <Stat label="Calls" value={String(row.total)} />
          <Stat label="Talk time" value={formatTalk(row.talkSeconds)} />
          <Stat label="Answer rate" value={`${row.answerRate}%`} />
          <Stat label="Confirmed" value={String(row.outcomeConfirmed)} />
          <Stat label="Outcome not set" value={String(row.outcomeNotSet)} />
        </div>
      ) : (
        <p className="empty-state">No calls in this range yet.</p>
      )}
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