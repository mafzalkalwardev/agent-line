"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AdminPortal } from "@/components/admin-portal";
import { api, type AgentUser, type Channel } from "@/components/api";
import { useAgent } from "@/components/providers";

type TrunkMode = "simulate" | "gateway" | "infinix";

interface GatewayForm {
  host: string;
  port: string;
  username: string;
  passwordSet: boolean;
  trunkMode: TrunkMode;
  infinix?: { username: string; host: string; port: string; ready: boolean };
}

const blankGateway: GatewayForm = { host: "", port: "5060", username: "", passwordSet: false, trunkMode: "simulate" };
const blankAgent = { username: "", displayName: "", password: "", simSlot: "" };

export default function AdminPage() {
  const me = useAgent();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [gateway, setGateway] = useState<GatewayForm>(blankGateway);
  const [password, setPassword] = useState("");
  const [caller, setCaller] = useState("03001234567");
  const [slot, setSlot] = useState(1);
  const [agentForm, setAgentForm] = useState(blankAgent);
  const [agents, setAgents] = useState<AgentUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [loadError, setLoadError] = useState("");
  const [message, setMessage] = useState("");
  const [temporaryPassword, setTemporaryPassword] = useState<{ username: string; password: string } | null>(null);
  const requestId = useRef(0);
  const mounted = useRef(true);
  const actionLock = useRef(false);

  const load = useCallback(async (quiet = false) => {
    const request = ++requestId.current;
    if (!quiet) setLoading(true);
    setLoadError("");
    try {
      const [lineData, gatewayData, agentData] = await Promise.all([
        api<{ channels: Channel[] }>("/api/admin/sims"),
        api<GatewayForm>("/api/admin/gateway"),
        api<{ agents: AgentUser[] }>("/api/admin/agents"),
      ]);
      if (!mounted.current || request !== requestId.current) return;
      setChannels(lineData.channels);
      setGateway(gatewayData);
      setAgents(agentData.agents);
      setSlot((current) => lineData.channels.some((line) => line.slot === current) ? current : lineData.channels[0]?.slot ?? 1);
    } catch (error) {
      if (mounted.current && request === requestId.current) setLoadError(error instanceof Error ? error.message : "Admin data could not be loaded.");
    } finally {
      if (mounted.current && request === requestId.current && !quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    if (me.role === "admin") void load();
    return () => {
      mounted.current = false;
      requestId.current += 1;
    };
  }, [me.role, load]);

  if (me.role !== "admin") {
    return <main className="desk admin-desk"><section className="panel stack"><h1 className="display">Admin access required</h1><p>This page is for administrators.</p><Link href="/">Return to the call desk</Link></section></main>;
  }

  async function runAction(label: string, action: () => Promise<void>, success: string) {
    if (actionLock.current || busy) return;
    actionLock.current = true;
    setBusy(label);
    setMessage("");
    setTemporaryPassword(null);
    try {
      await action();
      setMessage(success);
      await load(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "That change could not be saved.");
    } finally {
      actionLock.current = false;
      setBusy("");
    }
  }

  async function createAgent(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runAction("create-agent", async () => {
      const result = await api<{ agent: AgentUser }>("/api/admin/agents", {
        method: "POST",
        body: JSON.stringify({
          username: agentForm.username.trim().toLowerCase(),
          displayName: agentForm.displayName.trim(),
          password: agentForm.password,
          simSlot: agentForm.simSlot ? Number(agentForm.simSlot) : null,
        }),
      });
      setAgentForm(blankAgent);
      setMessage(`${result.agent.displayName} can sign in as ${result.agent.username}${result.agent.simNumber ? ` on ${result.agent.simNumber}` : "; assign a SIM before calling"}.`);
    }, "Agent created.");
  }

  async function assignLine(agent: AgentUser, value: string) {
    const simSlot = value ? Number(value) : null;
    const holder = simSlot ? agents.find((item) => item.simSlot === simSlot && item.id !== agent.id) : undefined;
    const nextLine = simSlot ? channels.find((line) => line.slot === simSlot) : undefined;
    if (holder && !window.confirm(`Assign ${nextLine?.e164 || `line ${simSlot}`} to ${agent.displayName}? ${holder.displayName} will become unassigned.`)) return;
    await runAction(`assign-${agent.id}`, async () => {
      await api(`/api/admin/agents/${agent.id}`, { method: "PATCH", body: JSON.stringify({ simSlot }) });
    }, `${agent.displayName}’s line assignment was saved.`);
  }

  async function resetPassword(agent: AgentUser) {
    await runAction(`password-${agent.id}`, async () => {
      const result = await api<{ username: string; password: string }>(`/api/admin/agents/${agent.id}/password`, { method: "POST" });
      setTemporaryPassword(result);
    }, `A temporary password was created for ${agent.username}.`);
  }

  async function removeAgent(agent: AgentUser) {
    if (!window.confirm(`Remove ${agent.displayName} (${agent.username})? They will no longer be able to sign in.`)) return;
    await runAction(`remove-${agent.id}`, async () => {
      await api(`/api/admin/agents/${agent.id}`, { method: "DELETE" });
    }, `${agent.displayName} was removed.`);
  }

  async function saveSims() {
    await runAction("save-sims", async () => {
      await api("/api/admin/sims", {
        method: "PUT",
        body: JSON.stringify({ sims: channels.map(({ slot, e164, dialPrefix, isPrimary }) => ({ slot, e164, dialPrefix, isPrimary })) }),
      });
    }, "SIM numbers and dial prefixes saved.");
  }

  async function saveGateway() {
    if (actionLock.current || busy) return;
    actionLock.current = true;
    setBusy("save-gateway");
    setMessage("");
    let gatewaySaved = false;
    try {
      await api("/api/admin/gateway", {
        method: "PUT",
        body: JSON.stringify({ host: gateway.host, port: gateway.port, username: gateway.username, password }),
      });
      gatewaySaved = true;
      await api("/api/admin/settings", { method: "PUT", body: JSON.stringify({ trunkMode: gateway.trunkMode }) });
      setPassword("");
      setMessage("Gateway settings saved. Asterisk may need a reload after connection changes.");
      await load(true);
    } catch (error) {
      setMessage(gatewaySaved
        ? `Connection settings were saved, but the trunk mode was not: ${error instanceof Error ? error.message : "request failed"}`
        : error instanceof Error ? error.message : "Gateway settings could not be saved.");
      if (gatewaySaved) await load(true);
    } finally {
      actionLock.current = false;
      setBusy("");
    }
  }

  const saveTestCall = () => runAction("simulate", async () => {
    await api("/api/admin/simulate", { method: "POST", body: JSON.stringify({ slot, callerNumber: caller }) });
  }, `Simulated incoming call started on line ${slot}.`);

  return (
    <main className="desk admin-desk admin-layout">
      <section className="admin-title panel stack">
        <div className="admin-title-row">
          <div><p className="eyebrow">Administration</p><h1 className="display">Team and phone lines</h1></div>
          <button type="button" disabled={loading || Boolean(busy)} onClick={() => void load()}>Refresh</button>
        </div>
        <p>Set up the team once, assign each person a line, then review calls and connection settings.</p>
        <nav className="section-nav" aria-label="Admin sections">
          <a href="#agents">Agents</a><a href="#lines">SIM lines</a><a href="#trunk">Phone connection</a><a href="#reports">Reports</a>
        </nav>
        {loadError ? <div className="error" role="alert">{loadError}<button type="button" onClick={() => void load()}>Try again</button></div> : null}
        {message ? <p className="success-message" role="status">{message}</p> : null}
        {loading ? <p className="hint" role="status">Loading team and line settings…</p> : null}
        {temporaryPassword ? (
          <div className="password-reveal" role="status">
            <div><strong>Temporary password for {temporaryPassword.username}</strong><code>{temporaryPassword.password}</code><small>Copy it now and share it with that agent securely. It will not be shown again.</small></div>
            <button type="button" onClick={() => void navigator.clipboard?.writeText(temporaryPassword.password)}>Copy</button>
            <button type="button" aria-label="Hide temporary password" onClick={() => setTemporaryPassword(null)}>Hide</button>
          </div>
        ) : null}
      </section>

      <section className="panel stack admin-section" id="agents">
        <div><p className="eyebrow">Access and assignments</p><h2 className="display">Agents</h2><p className="hint">Each SIM can be assigned to one agent. An unassigned person can sign in but cannot place calls.</p></div>
        <form className="admin-create-form" onSubmit={(event) => void createAgent(event)}>
          <label className="stack">Display name<input autoComplete="name" value={agentForm.displayName} onChange={(event) => setAgentForm({ ...agentForm, displayName: event.target.value })} required /></label>
          <label className="stack">Username<input autoComplete="off" value={agentForm.username} onChange={(event) => setAgentForm({ ...agentForm, username: event.target.value.toLowerCase().replace(/[^a-z0-9]/g, "") })} minLength={2} maxLength={31} pattern="[a-z][a-z0-9]+" title="Use 2 to 31 lowercase letters or numbers, starting with a letter." required /></label>
          <label className="stack">Temporary password<input type="password" autoComplete="new-password" value={agentForm.password} onChange={(event) => setAgentForm({ ...agentForm, password: event.target.value })} minLength={8} required /></label>
          <label className="stack">SIM line<select value={agentForm.simSlot} onChange={(event) => setAgentForm({ ...agentForm, simSlot: event.target.value })}><option value="">Assign later</option>{channels.map((line) => { const holder = agents.find((agent) => agent.simSlot === line.slot); return <option key={line.slot} value={line.slot} disabled={!line.e164 || Boolean(holder)}>{line.e164 || `Line ${line.slot}`}{holder ? ` · assigned to ${holder.displayName}` : ""}</option>; })}</select></label>
          <button className="primary" type="submit" disabled={Boolean(busy) || loading}>{busy === "create-agent" ? "Creating…" : "Create agent"}</button>
        </form>
        <div className="agent-list">
          <div className="agent-list-header"><span>Person</span><span>Assigned line</span><span>Account actions</span></div>
          {agents.map((agent) => (
            <article className="agent-row" key={agent.id}>
              <div className="agent-identity"><strong>{agent.displayName}</strong><span>@{agent.username}</span></div>
              <div className="assignment-control">
                <label className="sr-only" htmlFor={`assignment-${agent.id}`}>SIM line for {agent.displayName}</label>
                <select id={`assignment-${agent.id}`} value={agent.simSlot ?? ""} disabled={Boolean(busy) || loading} onChange={(event) => void assignLine(agent, event.target.value)}>
                  <option value="">No line assigned</option>
                  {channels.map((line) => {
                    const holder = agents.find((item) => item.simSlot === line.slot && item.id !== agent.id);
                    return <option key={line.slot} value={line.slot} disabled={!line.e164}>{line.e164 || `Line ${line.slot}`}{holder ? ` · reassign from ${holder.displayName}` : ""}</option>;
                  })}
                </select>
              </div>
              <div className="row agent-actions">
                <button type="button" disabled={Boolean(busy)} onClick={() => void resetPassword(agent)}>{busy === `password-${agent.id}` ? "Resetting…" : "Reset password"}</button>
                <button type="button" className="danger" disabled={Boolean(busy)} onClick={() => void removeAgent(agent)}>{busy === `remove-${agent.id}` ? "Removing…" : "Remove"}</button>
              </div>
            </article>
          ))}
          {!loading && agents.length === 0 ? <p className="empty-state">No agents yet. Create the first agent above.</p> : null}
        </div>
      </section>

      <section className="panel stack admin-section" id="lines">
        <div><p className="eyebrow">Numbers and routing</p><h2 className="display">SIM lines</h2><p className="hint">Enter Pakistan mobile numbers and the prefix your GSM phone or gateway expects.</p></div>
        <div className="sim-table">
          <div className="sim-table-header"><span>Line</span><span>Number</span><span>Dial prefix</span><span>Assigned to</span><span>Primary</span></div>
          {channels.map((line) => {
            const holder = agents.find((agent) => agent.simSlot === line.slot);
            return (
              <div className="sim-edit-row" key={line.slot}>
                <strong>Line {line.slot}</strong>
                <label><span className="sr-only">SIM {line.slot} number</span><input inputMode="tel" autoComplete="tel" value={line.e164} disabled={Boolean(busy)} onChange={(event) => setChannels((items) => items.map((item) => item.slot === line.slot ? { ...item, e164: event.target.value } : item))} placeholder="03xx xxx xxxx" /></label>
                <label><span className="sr-only">SIM {line.slot} dial prefix</span><input value={line.dialPrefix} disabled={Boolean(busy)} onChange={(event) => setChannels((items) => items.map((item) => item.slot === line.slot ? { ...item, dialPrefix: event.target.value } : item))} /></label>
                <span>{holder?.displayName || <span className="muted">Unassigned</span>}</span>
                <label className="primary-choice"><input type="radio" name="primary-line" aria-label={`Make line ${line.slot} primary`} checked={line.isPrimary} disabled={Boolean(busy)} onChange={() => setChannels((items) => items.map((item) => ({ ...item, isPrimary: item.slot === line.slot })))} />Primary</label>
              </div>
            );
          })}
          {!loading && channels.length === 0 ? <p className="empty-state">SIM lines could not be loaded. Refresh to try again.</p> : null}
        </div>
        <div className="admin-save-row"><p className="hint">One line must be marked primary. Saving can update Asterisk dialplan configuration.</p><button className="primary" type="button" disabled={Boolean(busy) || loading || channels.length !== 10} onClick={() => void saveSims()}>{busy === "save-sims" ? "Saving lines…" : "Save SIM lines"}</button></div>
      </section>

      <section className="panel stack admin-section" id="trunk">
        <div><p className="eyebrow">PBX connection</p><h2 className="display">Phone connection</h2><p className="hint">Choose where Asterisk sends calls. SIP credentials remain on the server.</p></div>
        <fieldset className="trunk-options"><legend>Call route</legend>
          {([ ["simulate", "Simulation", "Test the desk without dialing a GSM phone."], ["infinix", "Infinix phone", "Use the connected dual-SIM Android phone."], ["gateway", "GSM gateway", "Use a SIP-connected GSM gateway."]] as const).map(([value, title, detail]) => (
            <label className={`trunk-option ${gateway.trunkMode === value ? "selected" : ""}`} key={value}>
              <input type="radio" name="trunk-mode" value={value} checked={gateway.trunkMode === value} disabled={Boolean(busy)} onChange={() => setGateway({ ...gateway, trunkMode: value })} />
              <span><strong>{title}</strong><small>{detail}</small></span>
            </label>
          ))}
        </fieldset>
        <div className="gateway-fields">
          <label className="stack">Gateway host<input autoComplete="off" value={gateway.host} disabled={Boolean(busy)} onChange={(event) => setGateway({ ...gateway, host: event.target.value })} placeholder="192.168.1.20" /></label>
          <label className="stack">SIP port<input inputMode="numeric" value={gateway.port} disabled={Boolean(busy)} onChange={(event) => setGateway({ ...gateway, port: event.target.value.replace(/\D/g, "").slice(0, 5) })} placeholder="5060" /></label>
          <label className="stack">SIP username<input autoComplete="off" value={gateway.username} disabled={Boolean(busy)} onChange={(event) => setGateway({ ...gateway, username: event.target.value })} /></label>
          <label className="stack">SIP password<input type="password" autoComplete="new-password" value={password} disabled={Boolean(busy)} onChange={(event) => setPassword(event.target.value)} placeholder={gateway.passwordSet ? "Set · leave blank to keep" : "Not set"} /></label>
        </div>
        <p className="secret-status">Gateway password: {gateway.passwordSet ? "configured" : "not configured"}. It is never sent back to this page.</p>
        <button className="primary" type="button" disabled={Boolean(busy) || loading} onClick={() => void saveGateway()}>{busy === "save-gateway" ? "Saving connection…" : "Save phone connection"}</button>

        <details className="setup-details">
          <summary>Infinix setup and test tools</summary>
          <div className="stack setup-content">
            <p>Line 1 uses the phone’s first SIM and line 2 its second SIM. Assign those two lines to agents and choose Infinix phone above.</p>
            <p>Phone SIP account: <strong>{gateway.infinix?.username || "infinix"}</strong> at <strong>{gateway.infinix?.host || "Asterisk host"}:{gateway.infinix?.port || "5060"}</strong>. Password {gateway.infinix?.ready ? "is configured on the server" : "is not configured"}; it is not returned to the browser.</p>
            <p>For a controlled test, this tool places a simulated incoming call through Asterisk; it does not dial a customer’s GSM number.</p>
            <div className="test-call-form">
              <label className="stack">Test line<select value={slot} disabled={Boolean(busy) || channels.length === 0} onChange={(event) => setSlot(Number(event.target.value))}>{channels.map((line) => <option key={line.slot} value={line.slot}>Line {line.slot} · {line.e164 || "No number"}</option>)}</select></label>
              <label className="stack">Test caller number<input inputMode="tel" value={caller} disabled={Boolean(busy)} onChange={(event) => setCaller(event.target.value)} /></label>
              <button type="button" disabled={Boolean(busy) || loading || !caller.trim()} onClick={() => void saveTestCall()}>{busy === "simulate" ? "Starting test…" : "Start simulated call"}</button>
            </div>
          </div>
        </details>
      </section>

      <section className="admin-section" id="reports"><AdminPortal /></section>
    </main>
  );
}
