"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, type AgentUser, type Channel } from "../api";
import { PageHeader } from "../ui/page-header";

const blankAgent = { username: "", displayName: "", password: "", simSlot: "" };

export function AgentsPage() {
  const [channels, setChannels] = useState<Channel[]>([]);
  const [gatewaySlots, setGatewaySlots] = useState<number[]>([]);
  const [agents, setAgents] = useState<AgentUser[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [agentForm, setAgentForm] = useState(blankAgent);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [temporaryPassword, setTemporaryPassword] = useState<{ username: string; password: string } | null>(null);
  const actionLock = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [lineData, agentData] = await Promise.all([
        api<{ channels: Channel[] }>("/api/admin/sims"),
        api<{ agents: AgentUser[]; gatewaySlots?: number[] }>("/api/admin/agents"),
      ]);
      setChannels(lineData.channels);
      setGatewaySlots(agentData.gatewaySlots ?? []);
      setAgents(agentData.agents);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function runAction(label: string, action: () => Promise<void>, success: string) {
    if (actionLock.current || busy) return;
    actionLock.current = true;
    setBusy(label);
    setMessage("");
    setTemporaryPassword(null);
    try {
      await action();
      setMessage(success);
      await load();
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
      await api("/api/admin/agents", {
        method: "POST",
        body: JSON.stringify({
          username: agentForm.username.trim().toLowerCase(),
          displayName: agentForm.displayName.trim(),
          password: agentForm.password,
          simSlot: agentForm.simSlot ? Number(agentForm.simSlot) : null,
        }),
      });
      setAgentForm(blankAgent);
      setDrawerOpen(false);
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
    if (!window.confirm(`Create a new temporary password for ${agent.displayName}?`)) return;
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

  return (
    <div className="admin-page stack">
      <PageHeader
        title="Agents"
        description="Each SIM line can be assigned to one agent."
        actions={<button type="button" className="primary" onClick={() => setDrawerOpen(true)}>Add agent</button>}
      />
      {message ? <p className="success-message" role="status">{message}</p> : null}
      {temporaryPassword ? (
        <div className="password-reveal" role="status">
          <div>
            <strong>Temporary password for {temporaryPassword.username}</strong>
            <code>{temporaryPassword.password}</code>
            <small>Copy it now. It will not be shown again.</small>
          </div>
          <button type="button" onClick={() => void navigator.clipboard?.writeText(temporaryPassword.password)}>Copy</button>
          <button type="button" onClick={() => setTemporaryPassword(null)}>Hide</button>
        </div>
      ) : null}
      <div className="panel table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Agent</th>
              <th>Username</th>
              <th>Assigned line</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {agents.map((agent) => (
              <tr key={agent.id}>
                <td className="text-nowrap">{agent.displayName}</td>
                <td className="text-nowrap">@{agent.username}</td>
                <td>
                  <select
                    className="agent-line-select"
                    aria-label={`Line for ${agent.displayName}`}
                    value={agent.simSlot ?? ""}
                    disabled={Boolean(busy) || loading}
                    onChange={(event) => void assignLine(agent, event.target.value)}
                  >
                    <option value="">No line</option>
                    {channels.map((line) => {
                      const holder = agents.find((item) => item.simSlot === line.slot && item.id !== agent.id);
                      const missingPhone = !gatewaySlots.includes(line.slot);
                      return (
                        <option key={line.slot} value={line.slot} disabled={!line.e164 || missingPhone}>
                          {line.e164 || `Line ${line.slot}`}{missingPhone ? " · no gateway phone" : ""}{holder ? ` · ${holder.displayName}` : ""}
                        </option>
                      );
                    })}
                  </select>
                </td>
                <td>
                  <div className="row table-actions agent-row-actions">
                    <button type="button" className="btn-quiet" disabled={Boolean(busy)} onClick={() => void resetPassword(agent)}>Reset password</button>
                    <button type="button" className="danger btn-quiet" disabled={Boolean(busy)} onClick={() => void removeAgent(agent)}>Remove</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && agents.length === 0 ? <p className="empty-state">No agents yet.</p> : null}
      </div>

      {drawerOpen ? (
        <div className="drawer-backdrop" role="presentation" onClick={() => setDrawerOpen(false)}>
          <aside className="drawer panel stack" onClick={(e) => e.stopPropagation()} aria-label="Add agent">
            <h2 className="display">Add agent</h2>
            <form className="stack" onSubmit={(event) => void createAgent(event)}>
              <label className="stack">Display name<input required value={agentForm.displayName} onChange={(e) => setAgentForm({ ...agentForm, displayName: e.target.value })} /></label>
              <label className="stack">Username<input required pattern="[a-z][a-z0-9]+" value={agentForm.username} onChange={(e) => setAgentForm({ ...agentForm, username: e.target.value.toLowerCase().replace(/[^a-z0-9]/g, "") })} /></label>
              <label className="stack">Temporary password<input type="password" required minLength={8} value={agentForm.password} onChange={(e) => setAgentForm({ ...agentForm, password: e.target.value })} /></label>
              <label className="stack">SIM line
                <select value={agentForm.simSlot} onChange={(e) => setAgentForm({ ...agentForm, simSlot: e.target.value })}>
                  <option value="">Assign later</option>
                  {channels.map((line) => (
                    <option key={line.slot} value={line.slot} disabled={!line.e164 || !gatewaySlots.includes(line.slot)}>
                      {line.e164 || `Line ${line.slot}`}{gatewaySlots.includes(line.slot) ? "" : " · no gateway phone"}
                    </option>
                  ))}
                </select>
              </label>
              <div className="row">
                <button className="primary" type="submit" disabled={Boolean(busy)}>{busy === "create-agent" ? "Creating…" : "Create agent"}</button>
                <button type="button" onClick={() => setDrawerOpen(false)}>Cancel</button>
              </div>
            </form>
          </aside>
        </div>
      ) : null}
    </div>
  );
}