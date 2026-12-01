"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { parseNumber } from "@/lib/numbers";
import { ApiError, api, type CallRecord, type Channel, type Customer } from "./api";
import { useAgent } from "./providers";
import { usePhone } from "./use-phone";

const dispositions = [
  ["answered", "Answered"],
  ["no_answer", "No answer"],
  ["callback", "Callback"],
  ["order_confirmed", "Order confirmed"],
] as const;

export function Desk() {
  const me = useAgent();
  const phone = usePhone(me.role === "agent");
  const reduce = useReducedMotion() === true;
  const params = useSearchParams();
  const [channels, setChannels] = useState<Channel[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [history, setHistory] = useState<CallRecord[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Customer[]>([]);
  const [note, setNote] = useState("");
  const [disposition, setDisposition] = useState("");
  const [linesFull, setLinesFull] = useState(false);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState({ name: "", city: "", orderRef: "", notes: "" });

  useEffect(() => {
    void api<{ channels: Channel[] }>("/api/channels").then((result) => setChannels(result.channels));
    const source = new EventSource("/api/events");
    source.onmessage = (event) => {
      const payload = JSON.parse(event.data) as { channels?: Channel[] };
      if (payload.channels) setChannels(payload.channels);
    };
    return () => source.close();
  }, []);

  const mine = channels.find((channel) => channel.state === "busy" && channel.agentUsername === me.username);
  const ringing = channels.find((channel) => channel.state === "ringing");
  const focus = mine ?? (me.role === "agent" ? ringing : undefined) ?? null;

  useEffect(() => {
    if (!focus?.remoteNumber) return;
    api<{ customer: Customer | null }>(`/api/customers/lookup?number=${encodeURIComponent(focus.remoteNumber)}`)
      .then((result) => setCustomer(result.customer))
      .catch(() => undefined);
  }, [focus?.remoteNumber]);

  useEffect(() => {
    const id = params.get("customer");
    if (!id) return;
    api<{ customer: Customer; calls: CallRecord[] }>(`/api/customers/${id}`)
      .then((result) => {
        setCustomer(result.customer);
        setHistory(result.calls);
      })
      .catch(() => undefined);
  }, [params]);

  useEffect(() => {
    if (!customer) return;
    api<{ calls: CallRecord[] }>(`/api/calls?customerId=${customer.id}`)
      .then((result) => setHistory(result.calls))
      .catch(() => undefined);
  }, [customer]);

  useEffect(() => {
    if (linesFull && channels.some((channel) => channel.state === "idle")) setLinesFull(false);
  }, [channels, linesFull]);

  async function dial(confirmInternational = false) {
    if (!customer) return;
    setMessage("");
    setNeedsConfirm(false);
    try {
      const placed = await api<{ sim: { e164: string } }>("/api/calls", {
        method: "POST",
        body: JSON.stringify({ customerId: customer.id, confirmInternational }),
      });
      phone.expectCaller(parseNumber(placed.sim.e164).gateway);
      setLinesFull(false);
      const rows = await api<{ calls: CallRecord[] }>(`/api/calls?customerId=${customer.id}`);
      setHistory(rows.calls);
    } catch (error) {
      if (error instanceof ApiError && error.code === "lines_full") {
        setLinesFull(true);
        setMessage("All lines are full.");
        return;
      }
      if (error instanceof ApiError && error.code === "confirm_international") {
        setNeedsConfirm(true);
        setMessage(error.message);
        return;
      }
      setMessage(error instanceof Error ? error.message : "The call did not start.");
      const rows = await api<{ calls: CallRecord[] }>(`/api/calls?customerId=${customer.id}`);
      setHistory(rows.calls);
    }
  }

  async function finish(end: boolean) {
    if (!focus?.callId) return;
    await api(`/api/calls/${focus.callId}`, {
      method: "PATCH",
      body: JSON.stringify({ note, disposition: disposition || undefined, end, customerId: customer?.id }),
    });
    if (end) await phone.hangUp();
  }

  return (
    <main className="desk">
      <audio ref={phone.audioRef} autoPlay />
      <section className="rack" aria-label="SIM channels">
        {channels.map((channel) => (
          <motion.article
            key={channel.slot}
            className={`lamp ${channel.state}`}
            animate={{ backgroundColor: channel.state === "busy" ? "#1b2a4a" : channel.state === "ringing" ? "#e3a008" : "#f3eee4" }}
            transition={{ duration: reduce ? 0 : 0.4 }}
          >
            <strong className="display">
              {channel.slot} {channel.isPrimary ? <span className="primary-mark">Primary</span> : null}
            </strong>
            <small>{channel.e164 || "No number"}</small>
            <small>{channel.state === "busy" ? channel.agentName || "Busy" : channel.state}</small>
          </motion.article>
        ))}
      </section>

      <section className={`ticket stack ${focus?.state === "ringing" ? "ticket-ringing" : ""}`}>
        <p className="status-pill">
          Phone {phone.status}. {phone.detail}
        </p>
        <h2 className="display">{focus ? (focus.state === "ringing" ? "Ringing" : "On a call") : "Ready"}</h2>
        {focus ? (
          <>
            <p>
              SIM {focus.e164 || `slot ${focus.slot}`} · {focus.remoteNumber} · {focus.direction}
            </p>
            <div className="row">
              {focus.state === "ringing" && phone.invitation ? (
                <button className="answer" type="button" onClick={() => void phone.answer()}>
                  Answer
                </button>
              ) : null}
              <button type="button" onClick={() => phone.toggleMute()} disabled={!phone.session}>
                {phone.muted ? "Unmute" : "Mute"}
              </button>
              <button className="danger" type="button" onClick={() => void finish(true)}>
                Hang up
              </button>
            </div>
            <div className="row">
              {dispositions.map(([value, label]) => (
                <button key={value} type="button" className={disposition === value ? "primary" : ""} onClick={() => setDisposition(value)}>
                  {label}
                </button>
              ))}
            </div>
            <label className="stack">
              Note
              <textarea value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <button type="button" onClick={() => void finish(false)}>
              Save note
            </button>
          </>
        ) : (
          <>
            <label className="stack">
              Find a customer
              <input
                value={query}
                onChange={(event) => {
                  const value = event.target.value;
                  setQuery(value);
                  if (!value.trim()) {
                    setResults([]);
                    return;
                  }
                  void api<{ customers: Customer[] }>(`/api/customers?q=${encodeURIComponent(value)}`).then((result) =>
                    setResults(result.customers),
                  );
                }}
              />
            </label>
            {results.map((item) => (
              <button key={item.id} type="button" onClick={() => setCustomer(item)}>
                {item.name} · {item.mobile}
              </button>
            ))}
            <button className="answer" type="button" disabled={!customer || linesFull} onClick={() => void dial(false)}>
              {linesFull ? "Lines are full" : "Call"}
            </button>
            {needsConfirm ? (
              <button className="primary" type="button" onClick={() => void dial(true)}>
                Confirm international call
              </button>
            ) : null}
          </>
        )}
        {message ? <p className="error">{message}</p> : null}
      </section>

      <motion.aside
        className="docket stack"
        initial={reduce ? false : { x: 28, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ duration: reduce ? 0 : 0.24 }}
        key={customer?.id ?? focus?.remoteNumber ?? "empty"}
      >
        <h2 className="display">{customer ? customer.name : "Customer"}</h2>
        {customer ? (
          <>
            <p>{customer.mobile}</p>
            <p>{customer.city || "No city"} · {customer.orderRef || "No order"}</p>
            <p>{customer.notes}</p>
            <h3 className="display">Call history</h3>
            {history.length === 0 ? <p>No calls yet.</p> : null}
            {history.slice(0, 6).map((call) => (
              <p key={call.id}>
                {call.direction} · {call.simNumber || "SIM"} · {call.disposition || "open"}
              </p>
            ))}
          </>
        ) : focus?.remoteNumber ? (
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              void api<{ customer: Customer }>("/api/customers", {
                method: "POST",
                body: JSON.stringify({ ...draft, mobile: focus.remoteNumber, callId: focus.callId }),
              }).then((result) => setCustomer(result.customer));
            }}
          >
            <p>Unknown number {focus.remoteNumber}. Save them from this call.</p>
            <input placeholder="Name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required />
            <input placeholder="City" value={draft.city} onChange={(event) => setDraft({ ...draft, city: event.target.value })} />
            <input placeholder="Order reference" value={draft.orderRef} onChange={(event) => setDraft({ ...draft, orderRef: event.target.value })} />
            <textarea placeholder="Notes" value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} />
            <button className="primary" type="submit">Save customer</button>
          </form>
        ) : (
          <p>A known mobile opens their order slip here.</p>
        )}
      </motion.aside>
    </main>
  );
}
