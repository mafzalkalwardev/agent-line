"use client";

import { useEffect, useState } from "react";
import { api, type Channel } from "@/components/api";
import { useAgent } from "@/components/providers";

interface GatewayForm {
  host: string;
  port: string;
  username: string;
  passwordSet: boolean;
  trunkMode: "simulate" | "gateway";
}

export default function AdminPage() {
  const me = useAgent();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [gateway, setGateway] = useState<GatewayForm>({ host: "", port: "5060", username: "", passwordSet: false, trunkMode: "simulate" });
  const [password, setPassword] = useState("");
  const [caller, setCaller] = useState("03001234567");
  const [slot, setSlot] = useState(1);
  const [agentForm, setAgentForm] = useState({ username: "", displayName: "", password: "" });
  const [agents, setAgents] = useState<{ id: number; username: string; displayName: string }[]>([]);
  const [message, setMessage] = useState("");

  function load() {
    void api<{ channels: Channel[] }>("/api/admin/sims").then((result) => setChannels(result.channels));
    void api<GatewayForm>("/api/admin/gateway").then(setGateway);
    void api<{ agents: { id: number; username: string; displayName: string }[] }>("/api/admin/agents").then((result) =>
      setAgents(result.agents),
    );
  }

  useEffect(() => {
    if (me.role === "admin") load();
  }, [me.role]);

  if (me.role !== "admin") return <main className="desk">An admin has to open this page.</main>;

  return (
    <main className="desk" style={{ gridTemplateColumns: "1fr" }}>
      <section className="panel stack">
        <h1 className="display">Lines and trunk</h1>
        <p>The gateway host and SIP password stay in the environment. This page never shows the password again.</p>
        {channels.map((channel) => (
          <div className="row" key={channel.slot}>
            <strong className="display">{channel.slot}</strong>
            <input
              aria-label={`SIM ${channel.slot} number`}
              value={channel.e164}
              onChange={(event) =>
                setChannels(channels.map((item) => (item.slot === channel.slot ? { ...item, e164: event.target.value } : item)))
              }
            />
            <input
              aria-label={`SIM ${channel.slot} prefix`}
              value={channel.dialPrefix}
              onChange={(event) =>
                setChannels(channels.map((item) => (item.slot === channel.slot ? { ...item, dialPrefix: event.target.value } : item)))
              }
            />
            <label>
              <input
                type="radio"
                name="primary"
                checked={channel.isPrimary}
                onChange={() => setChannels(channels.map((item) => ({ ...item, isPrimary: item.slot === channel.slot })))}
              />{" "}
              Primary
            </label>
          </div>
        ))}
        <button
          className="primary"
          type="button"
          onClick={() => {
            void api("/api/admin/sims", {
              method: "PUT",
              body: JSON.stringify({
                sims: channels.map((channel) => ({
                  slot: channel.slot,
                  e164: channel.e164,
                  dialPrefix: channel.dialPrefix,
                  isPrimary: channel.isPrimary,
                })),
              }),
            })
              .then(() => setMessage("SIM numbers saved."))
              .catch((error: Error) => setMessage(error.message));
          }}
        >
          Save SIM numbers
        </button>
      </section>

      <section className="panel stack">
        <h2 className="display">Gateway</h2>
        <p>Password is {gateway.passwordSet ? "set" : "not set"}.</p>
        <div className="row">
          <input aria-label="Gateway host" value={gateway.host} onChange={(event) => setGateway({ ...gateway, host: event.target.value })} />
          <input aria-label="Gateway port" value={gateway.port} onChange={(event) => setGateway({ ...gateway, port: event.target.value })} />
          <input aria-label="Gateway username" value={gateway.username} onChange={(event) => setGateway({ ...gateway, username: event.target.value })} />
          <input aria-label="Gateway SIP password" type="password" placeholder="Leave blank to keep" value={password} onChange={(event) => setPassword(event.target.value)} />
        </div>
        <div className="row">
          <button type="button" className={gateway.trunkMode === "simulate" ? "primary" : ""} onClick={() => setGateway({ ...gateway, trunkMode: "simulate" })}>
            Simulate trunk
          </button>
          <button type="button" className={gateway.trunkMode === "gateway" ? "primary" : ""} onClick={() => setGateway({ ...gateway, trunkMode: "gateway" })}>
            Gateway trunk
          </button>
        </div>
        <button
          className="primary"
          type="button"
          onClick={() => {
            void api("/api/admin/gateway", {
              method: "PUT",
              body: JSON.stringify({ host: gateway.host, port: gateway.port, username: gateway.username, password }),
            })
              .then(() => api("/api/admin/settings", { method: "PUT", body: JSON.stringify({ trunkMode: gateway.trunkMode }) }))
              .then(() => {
                setPassword("");
                setMessage("Gateway settings saved. Restart Asterisk if the host changed.");
                load();
              })
              .catch((error: Error) => setMessage(error.message));
          }}
        >
          Save gateway
        </button>
        <div className="row">
          <select aria-label="Simulate slot" value={slot} onChange={(event) => setSlot(Number(event.target.value))}>
            {channels.map((channel) => (
              <option key={channel.slot} value={channel.slot}>
                Slot {channel.slot}
              </option>
            ))}
          </select>
          <input aria-label="Simulate caller" value={caller} onChange={(event) => setCaller(event.target.value)} />
          <button
            type="button"
            onClick={() => {
              void api("/api/admin/simulate", { method: "POST", body: JSON.stringify({ slot, callerNumber: caller }) })
                .then(() => setMessage("Simulated call is ringing the queue."))
                .catch((error: Error) => setMessage(error.message));
            }}
          >
            Place simulated call
          </button>
        </div>
      </section>

      <section className="panel stack">
        <h2 className="display">Agents</h2>
        <div className="row">
          <input placeholder="username" value={agentForm.username} onChange={(event) => setAgentForm({ ...agentForm, username: event.target.value })} />
          <input placeholder="Display name" value={agentForm.displayName} onChange={(event) => setAgentForm({ ...agentForm, displayName: event.target.value })} />
          <input placeholder="Password" type="password" value={agentForm.password} onChange={(event) => setAgentForm({ ...agentForm, password: event.target.value })} />
          <button
            type="button"
            onClick={() => {
              void api("/api/admin/agents", { method: "POST", body: JSON.stringify(agentForm) })
                .then(() => {
                  setAgentForm({ username: "", displayName: "", password: "" });
                  load();
                })
                .catch((error: Error) => setMessage(error.message));
            }}
          >
            Add agent
          </button>
        </div>
        {agents.map((agent) => (
          <div className="row" key={agent.id}>
            <span>
              {agent.displayName} ({agent.username})
            </span>
            <button type="button" onClick={() => void api(`/api/admin/agents/${agent.id}`, { method: "DELETE" }).then(load)}>
              Remove
            </button>
          </div>
        ))}
        {message ? <p className="error">{message}</p> : null}
      </section>
    </main>
  );
}
