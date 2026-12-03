"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, type CallRecord, type Channel } from "../api";
import { AdminPageHeader } from "./admin-page-header";
import { CallResultBadge } from "../ui/call-result-badge";
import { callDirectionLabel } from "@/lib/call-result";
import { formatFriendlyDateTime } from "@/lib/format-call-time";
import { formatTalk, talkSeconds, type CallSummary } from "@/lib/stats";
import { isShopToday } from "@/lib/shop-timezone";

type GatewayStatus = {
  trunkMode: string;
  host: string;
  infinix?: { ready: boolean };
};

export function OverviewPage() {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [gateway, setGateway] = useState<GatewayStatus | null>(null);
  const [summary, setSummary] = useState<CallSummary | null>(null);
  const [callList, setCallList] = useState<CallRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => new Date());
  const mounted = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [lineData, gatewayData, stats, callData] = await Promise.all([
        api<{ channels: Channel[] }>("/api/admin/sims"),
        api<GatewayStatus>("/api/admin/gateway"),
        api<CallSummary>("/api/admin/stats"),
        api<{ calls: CallRecord[] }>("/api/calls"),
      ]);
      if (!mounted.current) return;
      setChannels(lineData.channels);
      setGateway(gatewayData);
      setSummary(stats);
      setCallList(callData.calls);
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : "Overview could not be loaded.");
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load();
    const tick = window.setInterval(() => setNow(new Date()), 30_000);
    return () => {
      mounted.current = false;
      window.clearInterval(tick);
    };
  }, [load]);

  const recentCalls = callList.slice(0, 10);
  const callsTodayShop = callList.filter((c) => isShopToday(c.startedAt, now)).length;

  const configured = channels.filter((c) => c.e164);
  const free = configured.filter((c) => c.state === "idle").length;
  const trunkLabel =
    gateway?.trunkMode === "infinix"
      ? gateway.infinix?.ready
        ? "Infinix phone ready"
        : "Infinix not configured"
      : gateway?.trunkMode === "gateway"
        ? gateway.host
          ? `GSM gateway · ${gateway.host}`
          : "Gateway not configured"
        : "Simulate";

  return (
    <div className="admin-page stack">
      <AdminPageHeader
        title="Overview"
        description="Shop health at a glance."
        tight
        actions={
          <button type="button" className="btn-quiet" disabled={loading} onClick={() => void load()}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        }
      />
      {error ? (
        <div className="error-row">
          <p className="error" role="alert">{error}</p>
          <button type="button" onClick={() => void load()}>Try again</button>
        </div>
      ) : null}
      {summary ? (
        <div className="stats admin-overview-stats">
          <article className="stat" title={`Server stats API (UTC server day): ${summary.today.calls}. Overview uses shop timezone (America/New_York).`}>
            <p>Calls today</p>
            <strong className="display">{callsTodayShop}</strong>
          </article>
          <article className="stat"><p>Talk today</p><strong className="display">{formatTalk(summary.today.talkSeconds)}</strong></article>
          <article className="stat"><p>Lines free</p><strong className="display">{configured.length ? `${free} / ${configured.length}` : "—"}</strong></article>
          <article className="stat"><p>Connection</p><strong className="display text-nowrap">{trunkLabel}</strong></article>
        </div>
      ) : null}
      <section className="panel stack">
        <div className="section-head">
          <h2 className="display">Recent calls</h2>
          <Link href="/admin/call-history">All call history</Link>
        </div>
        {loading && callList.length === 0 ? <p className="empty-state">Loading…</p> : null}
        {!loading && callList.length === 0 ? <p className="empty-state">No calls yet.</p> : null}
        {recentCalls.length > 0 ? (
          <table className="admin-table">
            <thead>
              <tr>
                <th>When</th>
                <th>Duration</th>
                <th>Agent</th>
                <th>Number</th>
                <th>Direction</th>
                <th>Result</th>
              </tr>
            </thead>
            <tbody>
              {recentCalls.map((call) => (
                <tr key={call.id}>
                  <td className="text-nowrap">{formatFriendlyDateTime(call.startedAt, now)}</td>
                  <td className="text-nowrap">{formatTalk(talkSeconds(call.startedAt, call.endedAt, now))}</td>
                  <td className="text-nowrap">{call.agent?.displayName || "Unassigned"}</td>
                  <td className="text-nowrap">{call.customer?.name || call.remoteNumber}</td>
                  <td className="text-nowrap">{callDirectionLabel(call.direction)}</td>
                  <td><CallResultBadge disposition={call.disposition} endedAt={call.endedAt} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>
    </div>
  );
}