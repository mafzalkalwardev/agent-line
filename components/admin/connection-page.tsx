"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { PageHeader } from "../ui/page-header";

type TrunkMode = "gateway" | "infinix";
type GatewayForm = {
  host: string;
  port: string;
  username: string;
  passwordSet: boolean;
  trunkMode: TrunkMode;
  infinix?: { username: string; host: string; port: string; ready: boolean };
};

const blankGateway: GatewayForm = { host: "", port: "5060", username: "", passwordSet: false, trunkMode: "gateway" };

type RecordingStatus = {
  bytes: number;
  bytesFormatted: string;
  freeBytes: number | null;
  freeBytesFormatted: string | null;
  retentionDays: number;
  agentRecordingsAllowed: boolean;
  recordingDisclaimerEnabled: boolean;
  recordingNoticeWarning?: string | null;
  diskWarning: boolean;
  diskWarningMessage: string;
};

function snapshot(gateway: GatewayForm, password: string) {
  return JSON.stringify({
    trunkMode: gateway.trunkMode,
    host: gateway.host,
    port: gateway.port,
    username: gateway.username,
    password,
  });
}

export function ConnectionPage() {
  const [gateway, setGateway] = useState<GatewayForm>(blankGateway);
  const [password, setPassword] = useState("");
  const [savedSnap, setSavedSnap] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [recordings, setRecordings] = useState<RecordingStatus | null>(null);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const actionLock = useRef(false);

  const dirty = useMemo(() => savedSnap.length > 0 && snapshot(gateway, password) !== savedSnap, [gateway, password, savedSnap]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [data, recording] = await Promise.all([
        api<GatewayForm>("/api/admin/gateway"),
        api<RecordingStatus>("/api/admin/recording-status"),
      ]);
      setGateway(data);
      setRecordings(recording);
      setPassword("");
      setSavedSnap(snapshot(data, ""));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveGateway() {
    if (actionLock.current || busy || !dirty) return;
    actionLock.current = true;
    setBusy(true);
    setMessage("");
    try {
      await api("/api/admin/gateway", {
        method: "PUT",
        body: JSON.stringify({ host: gateway.host, port: gateway.port, username: gateway.username, password }),
      });
      await api("/api/admin/settings", { method: "PUT", body: JSON.stringify({ trunkMode: gateway.trunkMode }) });
      setPassword("");
      setMessage("Connection settings saved.");
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Connection could not be saved.");
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }

  function selectTrunk(mode: TrunkMode) {
    if (busy || loading) return;
    setGateway((prev) => ({ ...prev, trunkMode: mode }));
  }

  async function saveRecordingSettings(patch: {
    agentRecordingsAllowed?: boolean;
    recordingDisclaimerEnabled?: boolean;
  }) {
    setRecordingBusy(true);
    try {
      const updated = await api<RecordingStatus>("/api/admin/recording-settings", {
        method: "PUT",
        body: JSON.stringify(patch),
      });
      setRecordings(updated);
      setMessage("Recording settings saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Recording settings could not be saved.");
    } finally {
      setRecordingBusy(false);
    }
  }

  return (
    <div className="admin-page stack">
      {recordings?.diskWarning ? (
        <div className="panel error" role="alert">
          <strong>Recording storage warning</strong>
          <p>{recordings.diskWarningMessage}</p>
        </div>
      ) : null}
      <PageHeader
        title="Connection"
        description="Where Asterisk sends outbound calls."
        actions={
          <button className="primary connection-save" type="button" disabled={busy || loading || !dirty} onClick={() => void saveGateway()}>
            {busy ? "Saving…" : "Save connection"}
          </button>
        }
      />
      {message ? <p className="success-message" role="status">{message}</p> : null}
      <div className="stack connection-layout">
        <div className="connection-cards">
          <article
            className={`panel connection-card ${gateway.trunkMode === "infinix" ? "is-selected" : ""}`}
            onClick={() => selectTrunk("infinix")}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                selectTrunk("infinix");
              }
            }}
            role="button"
            tabIndex={0}
            aria-pressed={gateway.trunkMode === "infinix"}
          >
            <div className="connection-card-head">
              <input
                type="radio"
                name="trunk"
                checked={gateway.trunkMode === "infinix"}
                disabled={busy}
                onChange={() => selectTrunk("infinix")}
                onClick={(event) => event.stopPropagation()}
                aria-label="Infinix phone"
              />
              <div className="connection-card-copy">
                <strong className="display">Infinix phone</strong>
                <p className="hint">Dual-SIM Android with in-app SIP capture.</p>
              </div>
            </div>
            <p className="connection-status">
              {gateway.infinix?.ready ? "Account configured on server" : "Set INFINIX_SIP_PASSWORD on the server"}
            </p>
          </article>
          <article
            className={`panel connection-card ${gateway.trunkMode === "gateway" ? "is-selected" : ""}`}
            onClick={() => selectTrunk("gateway")}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                selectTrunk("gateway");
              }
            }}
            role="button"
            tabIndex={0}
            aria-pressed={gateway.trunkMode === "gateway"}
          >
            <div className="connection-card-head">
              <input
                type="radio"
                name="trunk"
                checked={gateway.trunkMode === "gateway"}
                disabled={busy}
                onChange={() => selectTrunk("gateway")}
                onClick={(event) => event.stopPropagation()}
                aria-label="GSM gateway"
              />
              <div className="connection-card-copy">
                <strong className="display">GSM gateway</strong>
                <p className="hint">SIP peer for a multi-SIM GSM box.</p>
              </div>
            </div>
            <p className="connection-status">
              {gateway.trunkMode === "gateway"
                ? "Enter gateway SIP details in the panel below."
                : "Select to configure a GSM gateway below."}
            </p>
          </article>
        </div>
        {gateway.trunkMode === "gateway" ? (
          <section className="panel connection-gateway-panel stack" aria-labelledby="gateway-fields-title">
            <h2 id="gateway-fields-title" className="display connection-gateway-title">
              GSM gateway connection
            </h2>
            <div className="stack gateway-fields">
              <label className="stack">Host<input value={gateway.host} disabled={busy || loading} onChange={(e) => setGateway({ ...gateway, host: e.target.value })} placeholder="192.168.1.20" /></label>
              <label className="stack">SIP port<input value={gateway.port} disabled={busy || loading} onChange={(e) => setGateway({ ...gateway, port: e.target.value.replace(/\D/g, "").slice(0, 5) })} /></label>
              <label className="stack">Username<input value={gateway.username} disabled={busy || loading} onChange={(e) => setGateway({ ...gateway, username: e.target.value })} /></label>
              <label className="stack">Password<input type="password" value={password} disabled={busy || loading} placeholder={gateway.passwordSet ? "Leave blank to keep" : "Required"} onChange={(e) => setPassword(e.target.value)} /></label>
              <p className="hint">Password status: {gateway.passwordSet ? "Configured" : "Not set"} (never shown after save).</p>
            </div>
          </section>
        ) : null}
        <section className="panel stack" aria-labelledby="recording-settings-title">
          <h2 id="recording-settings-title" className="display">
            Call recordings
          </h2>
          <p className="hint">
            Answered calls can be stored under <code>data/recordings</code>. Files are never public; play and download go
            through signed-in API routes only.
          </p>
          {recordings ? (
            <>
              <p className="hint">
                Storage: {recordings.bytesFormatted} used
                {recordings.freeBytesFormatted ? ` · ${recordings.freeBytesFormatted} free on disk` : null} · retention{" "}
                {recordings.retentionDays} days
              </p>
              <label className="row">
                <input
                  type="checkbox"
                  checked={recordings.agentRecordingsAllowed}
                  disabled={recordingBusy || loading}
                  onChange={(e) => void saveRecordingSettings({ agentRecordingsAllowed: e.target.checked })}
                />
                Allow agents to play and download their own recordings
              </label>
              <label className="row">
                <input
                  type="checkbox"
                  checked={recordings.recordingDisclaimerEnabled}
                  disabled={recordingBusy || loading}
                  onChange={(e) => void saveRecordingSettings({ recordingDisclaimerEnabled: e.target.checked })}
                />
                Play “this call may be recorded” on answered calls (requires{" "}
                <code>custom/call-recording-notice</code> on Asterisk)
              </label>
              {recordings.recordingNoticeWarning ? <p className="warning-banner" role="status">{recordings.recordingNoticeWarning}</p> : null}
            </>
          ) : (
            <p className="empty-state">Loading recording status…</p>
          )}
        </section>
      </div>
    </div>
  );
}