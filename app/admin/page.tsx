"use client";

import { useEffect, useState } from "react";
import { AdminPortal } from "@/components/admin-portal";
import { api, type AgentUser, type Channel } from "@/components/api";
import { useAgent } from "@/components/providers";

interface GatewayForm {
  host: string;
  port: string;
  username: string;
  passwordSet: boolean;
  trunkMode: "simulate" | "gateway" | "infinix";
  infinix?: { username: string; password: string; host: string; port: string; ready: boolean };
}

export default function AdminPage() {
  const me = useAgent();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [gateway, setGateway] = useState<GatewayForm>({ host: "", port: "5060", username: "", passwordSet: false, trunkMode: "simulate" });
  const [password, setPassword] = useState("");
  const [caller, setCaller] = useState("03001234567");
  const [slot, setSlot] = useState(1);
  const [agentForm, setAgentForm] = useState({ username: "", displayName: "", password: "", simSlot: "" });
  const [agents, setAgents] = useState<AgentUser[]>([]);
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);

  function load() {
    void api<{ channels: Channel[] }>("/api/admin/sims").then((result) => setChannels(result.channels));
    void api<GatewayForm>("/api/admin/gateway").then(setGateway);
    void api<{ agents: AgentUser[] }>("/api/admin/agents").then((result) => setAgents(result.agents));
  }

  useEffect(() => {
    if (me.role === "admin") load();
  }, [me.role]);

  if (me.role !== "admin") return <main className="desk">An admin has to open this page.</main>;

  return (
    <main className="desk admin-desk">
      <section className="panel stack">
        <h1 className="display">People</h1>
        <p>Create a username and password, then give that person any SIM. They sign in and call from that number.</p>
        <div className="row">
          <input
            placeholder="Name"
            aria-label="Name"
            value={agentForm.displayName}
            onChange={(event) => setAgentForm({ ...agentForm, displayName: event.target.value })}
          />
          <input
            placeholder="Username"
            aria-label="Username"
            value={agentForm.username}
            onChange={(event) => setAgentForm({ ...agentForm, username: event.target.value })}
          />
          <input
            placeholder="Password, 8 or more characters"
            aria-label="Password"
            type="password"
            value={agentForm.password}
            onChange={(event) => setAgentForm({ ...agentForm, password: event.target.value })}
          />
          <select aria-label="SIM number" value={agentForm.simSlot} onChange={(event) => setAgentForm({ ...agentForm, simSlot: event.target.value })}>
            <option value="">Choose a number</option>
            {channels.map((channel) => {
              const holder = agents.find((agent) => agent.simSlot === channel.slot);
              return (
                <option key={channel.slot} value={channel.slot}>
                  {channel.e164 || `Line ${channel.slot}`}
                  {holder ? ` · ${holder.displayName}` : ""}
                </option>
              );
            })}
          </select>
          <button
            className="primary"
            type="button"
            onClick={() => {
              void api<{ agent: AgentUser }>("/api/admin/agents", {
                method: "POST",
                body: JSON.stringify({
                  username: agentForm.username,
                  displayName: agentForm.displayName,
                  password: agentForm.password,
                  simSlot: agentForm.simSlot ? Number(agentForm.simSlot) : null,
                }),
              })
                .then((result) => {
                  setAgentForm({ username: "", displayName: "", password: "", simSlot: "" });
                  setMessage(
                    `${result.agent.displayName} can sign in as ${result.agent.username}${result.agent.simNumber ? ` on ${result.agent.simNumber}` : ""}.`,
                  );
                  load();
                  setRevision((value) => value + 1);
                })
                .catch((error: Error) => setMessage(error.message));
            }}
          >
            Create user
          </button>
        </div>
        {agents.map((agent) => (
          <div className="row" key={agent.id}>
            <span>
              {agent.displayName} ({agent.username})
            </span>
            <select
              aria-label={`Number for ${agent.username}`}
              value={agent.simSlot ?? ""}
              onChange={(event) => {
                const simSlot = event.target.value ? Number(event.target.value) : null;
                void api(`/api/admin/agents/${agent.id}`, { method: "PATCH", body: JSON.stringify({ simSlot }) })
                  .then(() => {
                    setMessage(`Updated the number for ${agent.displayName}.`);
                    load();
                    setRevision((value) => value + 1);
                  })
                  .catch((error: Error) => setMessage(error.message));
              }}
            >
              <option value="">No number</option>
              {channels.map((channel) => (
                <option key={channel.slot} value={channel.slot}>
                  {channel.e164 || `Line ${channel.slot}`}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                void api<{ username: string; password: string }>(`/api/admin/agents/${agent.id}/password`, { method: "POST" })
                  .then((result) => setMessage(`New password for ${result.username}: ${result.password}`))
                  .catch((error: Error) => setMessage(error.message));
              }}
            >
              New password
            </button>
            <button type="button" onClick={() => void api(`/api/admin/agents/${agent.id}`, { method: "DELETE" }).then(() => load())}>
              Remove
            </button>
          </div>
        ))}
        {message ? <p className="error">{message}</p> : null}
      </section>
      <AdminPortal revision={revision} />
      <section className="panel stack">
        <h2 className="display">Lines and trunk</h2>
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
              .then(() => {
                setMessage("SIM numbers saved. Each line keeps its own user.");
                setRevision((value) => value + 1);
              })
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
          <button type="button" className={gateway.trunkMode === "infinix" ? "primary" : ""} onClick={() => setGateway({ ...gateway, trunkMode: "infinix" })}>
            Infinix phone
          </button>
          <button type="button" className={gateway.trunkMode === "gateway" ? "primary" : ""} onClick={() => setGateway({ ...gateway, trunkMode: "gateway" })}>
            GSM box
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
        <h3 className="display">Infinix, both SIMs</h3>
        <p>
          Line 1 is the SIM in the phone&apos;s first slot. Line 2 is the second SIM. The phone bridges one call at a time.
          Save the real numbers on those two lines, assign each line to an agent, and choose Infinix phone.
        </p>
        <p>On the Infinix, install Shizuku 13.5.4, then Voice SIP Agent 0.4.3. Newer Shizuku crashes on this phone. Start Shizuku with wireless debugging, open the gateway, and allow it.</p>
        <div className="row">
          <input aria-label="Infinix SIP host" readOnly value={gateway.infinix?.host || ""} />
          <input aria-label="Infinix SIP port" readOnly value={gateway.infinix?.port || "5060"} />
          <input aria-label="Infinix SIP username" readOnly value={gateway.infinix?.username || "infinix"} />
          <input aria-label="Infinix SIP password" readOnly value={gateway.infinix?.password || ""} />
        </div>
        <p>In the app: UDP, SRTP off, and refuse a PBX call that does not name a SIM. Turn on incoming calls for both SIMs. The customer hears the SIM that carries the call.</p>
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

    </main>
  );
}
