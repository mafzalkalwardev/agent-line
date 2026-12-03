"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api, type AgentUser, type Channel } from "../api";
import { PageHeader } from "../ui/page-header";

function channelKey(channels: Channel[]): string {
  return JSON.stringify(channels.map((c) => ({ slot: c.slot, e164: c.e164, dialPrefix: c.dialPrefix, isPrimary: c.isPrimary })));
}

export function SimLinesPage() {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [agents, setAgents] = useState<AgentUser[]>([]);
  const [savedKey, setSavedKey] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [loadError, setLoadError] = useState("");

  const dirty = useMemo(() => channels.length > 0 && channelKey(channels) !== savedKey, [channels, savedKey]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [lineData, agentData] = await Promise.all([
        api<{ channels: Channel[] }>("/api/admin/sims"),
        api<{ agents: AgentUser[] }>("/api/admin/agents"),
      ]);
      setChannels(lineData.channels);
      setAgents(agentData.agents);
      setSavedKey(channelKey(lineData.channels));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "SIM lines could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  async function saveSims() {
    if (!window.confirm("Save SIM lines? This updates Asterisk dialplan and routing on the server.")) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await api<{ channels: Channel[] }>("/api/admin/sims", {
        method: "PUT",
        body: JSON.stringify({
          sims: channels.map(({ slot, e164, dialPrefix, isPrimary }) => ({ slot, e164, dialPrefix, isPrimary })),
        }),
      });
      setChannels(result.channels);
      setSavedKey(channelKey(result.channels));
      setMessage("SIM numbers and dial prefixes saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "SIM lines could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="admin-page stack sim-lines-page">
      <PageHeader title="SIM lines" description="Pakistan mobile numbers and GSM dial prefixes for each slot." />
      {loadError ? <p className="error" role="alert">{loadError}</p> : null}
      {message ? <p className="success-message" role="status">{message}</p> : null}
      {dirty ? <p className="warning-banner" role="status">You have unsaved line changes.</p> : null}
      <div className="panel sim-lines-table">
        <div className="sim-table-header sim-row-grid" role="row">
          <span>Line</span>
          <span>Number</span>
          <span>Prefix</span>
          <span>Agent</span>
          <span className="sim-col-primary">Primary</span>
          <span className="sim-col-status">Status</span>
        </div>
        {channels.map((line) => {
          const holder = agents.find((agent) => agent.simSlot === line.slot);
          const status = !line.e164 ? "Not configured" : line.state === "idle" ? "Free" : line.state === "ringing" ? "Ringing" : "On call";
          return (
            <div className="sim-row-grid" key={line.slot} role="row">
              <strong>Line {line.slot}</strong>
              <input className="sim-field" inputMode="tel" value={line.e164} disabled={busy} placeholder="03xx…" onChange={(e) => setChannels((items) => items.map((item) => item.slot === line.slot ? { ...item, e164: e.target.value } : item))} />
              <input className="sim-field" value={line.dialPrefix} disabled={busy} onChange={(e) => setChannels((items) => items.map((item) => item.slot === line.slot ? { ...item, dialPrefix: e.target.value } : item))} />
              <span className="text-nowrap sim-agent-cell">{holder?.displayName || "Unassigned"}</span>
              <div className="sim-col-primary primary-choice">
                <input type="radio" name="primary-line" aria-label={`Primary line ${line.slot}`} checked={line.isPrimary} disabled={busy} onChange={() => setChannels((items) => items.map((item) => ({ ...item, isPrimary: item.slot === line.slot })))} />
              </div>
              <span className="text-nowrap sim-col-status">{status}</span>
            </div>
          );
        })}
        {!loading && channels.length === 0 ? <p className="empty-state">No lines loaded.</p> : null}
      </div>
      <div className="sim-save-bar">
        <p className="hint">One line must be primary. Saving reloads generated dialplan on the server.</p>
        <button className="primary" type="button" disabled={busy || loading || channels.length !== 10 || !dirty} onClick={() => void saveSims()}>
          {busy ? "Saving…" : "Save SIM lines"}
        </button>
      </div>
    </div>
  );
}