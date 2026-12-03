"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { AdminPageHeader } from "./admin-page-header";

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

export function ConnectionPage() {
  const [gateway, setGateway] = useState<GatewayForm>(blankGateway);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const actionLock = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setGateway(await api<GatewayForm>("/api/admin/gateway"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveGateway() {
    if (actionLock.current || busy) return;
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

  return (
    <div className="admin-page stack">
      <AdminPageHeader title="Connection" description="Where Asterisk sends outbound calls." />
      {message ? <p className="success-message" role="status">{message}</p> : null}
      <div className="connection-cards">
        <article className={`panel connection-card ${gateway.trunkMode === "infinix" ? "is-selected" : ""}`}>
          <label className="connection-card-label">
            <input type="radio" name="trunk" checked={gateway.trunkMode === "infinix"} disabled={busy} onChange={() => setGateway({ ...gateway, trunkMode: "infinix" })} />
            <span>
              <strong className="display">Infinix phone</strong>
              <p className="hint">Dual-SIM Android with in-app SIP capture.</p>
            </span>
          </label>
          <p className="connection-status">
            {gateway.infinix?.ready ? "Account configured on server" : "Set INFINIX_SIP_PASSWORD on the server"}
          </p>
        </article>
        <article className={`panel connection-card ${gateway.trunkMode === "gateway" ? "is-selected" : ""}`}>
          <label className="connection-card-label">
            <input type="radio" name="trunk" checked={gateway.trunkMode === "gateway"} disabled={busy} onChange={() => setGateway({ ...gateway, trunkMode: "gateway" })} />
            <span>
              <strong className="display">GSM gateway</strong>
              <p className="hint">SIP peer for a multi-SIM GSM box.</p>
            </span>
          </label>
          {gateway.trunkMode === "gateway" ? (
            <div className="stack gateway-fields">
              <label className="stack">Host<input value={gateway.host} disabled={busy || loading} onChange={(e) => setGateway({ ...gateway, host: e.target.value })} placeholder="192.168.1.20" /></label>
              <label className="stack">SIP port<input value={gateway.port} disabled={busy || loading} onChange={(e) => setGateway({ ...gateway, port: e.target.value.replace(/\D/g, "").slice(0, 5) })} /></label>
              <label className="stack">Username<input value={gateway.username} disabled={busy || loading} onChange={(e) => setGateway({ ...gateway, username: e.target.value })} /></label>
              <label className="stack">Password<input type="password" value={password} disabled={busy || loading} placeholder={gateway.passwordSet ? "Leave blank to keep" : "Required"} onChange={(e) => setPassword(e.target.value)} /></label>
              <p className="hint">Password status: {gateway.passwordSet ? "Configured" : "Not set"} (never shown after save).</p>
            </div>
          ) : (
            <p className="hint">Gateway fields are hidden while Infinix is selected.</p>
          )}
        </article>
      </div>
      <button className="primary" type="button" disabled={busy || loading} onClick={() => void saveGateway()}>
        {busy ? "Saving…" : "Save connection"}
      </button>
    </div>
  );
}