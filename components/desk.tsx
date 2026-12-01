"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { parseNumber } from "@/lib/numbers";
import { formatTalk, talkSeconds } from "@/lib/stats";
import { ApiError, api, type CallRecord, type Channel, type Customer } from "./api";
import { Dialpad } from "./dialpad";
import { useAgent } from "./providers";
import { usePhone } from "./use-phone";

function outcomeLabel(value: string | null): string {
  if (value === "answered") return "Answered";
  if (value === "no_answer") return "No answer";
  if (value === "callback") return "Call back";
  if (value === "order_confirmed") return "Order confirmed";
  return "Still open";
}

function phoneLabel(status: string, detail: string, role: string): string {
  if (role !== "agent") return "You are signed in as admin. A line user takes the calls.";
  if (status === "registered") return "Your phone is connected.";
  if (status === "starting") return "Connecting your phone…";
  if (detail.toLowerCase().includes("certificate")) {
    return "Your phone needs a one-time permission. Open the phone check, accept it, then refresh.";
  }
  return "Your phone is offline. Refresh the page.";
}

const dispositions = [
  ["answered", "Answered"],
  ["no_answer", "No answer"],
  ["callback", "Call back"],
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
  const [note, setNote] = useState("");
  const [disposition, setDisposition] = useState("");
  const [linesFull, setLinesFull] = useState(false);
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState({ name: "", city: "", orderRef: "", notes: "" });
  const [digits, setDigits] = useState("");

  useEffect(() => {
    void api<{ channels: Channel[] }>("/api/channels").then((result) => setChannels(result.channels));
    const source = new EventSource("/api/events");
    source.onmessage = (event) => {
      const payload = JSON.parse(event.data) as { channels?: Channel[] };
      if (payload.channels) setChannels(payload.channels);
    };
    return () => source.close();
  }, []);

  const own = me.simSlot ? channels.find((channel) => channel.slot === me.simSlot) : undefined;
  const mine = channels.find((channel) => channel.state === "busy" && channel.agentUsername === me.username);
  const ringing = own?.state === "ringing" ? own : channels.find((channel) => channel.state === "ringing");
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
    if (me.role !== "agent" || customer) return;
    void api<{ calls: CallRecord[] }>("/api/calls").then((result) => setHistory(result.calls)).catch(() => undefined);
  }, [me.role, customer]);

  useEffect(() => {
    if (!customer) return;
    api<{ calls: CallRecord[] }>(`/api/calls?customerId=${customer.id}`)
      .then((result) => setHistory(result.calls))
      .catch(() => undefined);
  }, [customer]);

  useEffect(() => {
    const free = own ? own.state === "idle" : channels.some((channel) => channel.state === "idle");
    if (linesFull && free) setLinesFull(false);
  }, [channels, linesFull, own]);

  async function dial(confirmInternational = false) {
    const number = digits.trim();
    if (number.length < 3) return;
    setMessage("");
    setNeedsConfirm(false);
    try {
      const placed = await api<{ sim: { e164: string } }>("/api/calls", {
        method: "POST",
        body: JSON.stringify({ number, confirmInternational }),
      });
      const found = await api<{ customer: Customer | null }>(`/api/customers/lookup?number=${encodeURIComponent(number)}`);
      setCustomer(found.customer);
      phone.expectCaller(parseNumber(placed.sim.e164).gateway);
      setLinesFull(false);
      const rows = await api<{ calls: CallRecord[] }>("/api/calls");
      setHistory(rows.calls);
    } catch (error) {
      if (error instanceof ApiError && error.code === "lines_full") {
        setLinesFull(true);
        setMessage(error.message);
        return;
      }
      if (error instanceof ApiError && error.code === "confirm_international") {
        setNeedsConfirm(true);
        setMessage(error.message);
        return;
      }
      setMessage(error instanceof Error ? error.message : "The call did not start.");
      const rows = await api<{ calls: CallRecord[] }>("/api/calls");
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

  if (me.role === "admin") {
    return (
      <main className="desk admin-desk">
        <section className="panel stack">
          <h1 className="display">Reports</h1>
          <p>Add a person, assign any SIM, and read every agent’s calls.</p>
          <Link href="/admin">Open reports</Link>
        </section>
      </main>
    );
  }

  if (!me.simNumber) {
    return (
      <main className="desk admin-desk">
        <section className="panel stack">
          <h1 className="display">No number yet</h1>
          <p>Ask an admin to assign a SIM to {me.displayName}. You can sign in, but you cannot call until then.</p>
        </section>
      </main>
    );
  }

  return (
    <main className="desk">
      <audio ref={phone.audioRef} autoPlay />
      <section className="panel stack">
        <p className="hint">Your number</p>
        <h2 className="display">{me.simNumber}</h2>
        <p>{own?.state === "busy" ? "On a call" : own?.state === "ringing" ? "Ringing" : "Free"}</p>
      </section>

      <section className={`ticket stack ${focus?.state === "ringing" ? "ticket-ringing" : ""}`}>
        <p className="status-pill">{phoneLabel(phone.status, phone.detail, me.role)}</p>
        <h2 className="display">
          {focus
            ? focus.state === "ringing"
              ? `${customer?.name || focus.remoteNumber || "Someone"} is calling`
              : `On a call with ${customer?.name || focus.remoteNumber || "a customer"}`
            : "Ready to call"}
        </h2>
        {focus ? (
          <>
            <p className="hint">
              {focus.direction === "inbound" ? "Incoming" : "Outgoing"} on {focus.e164 || `line ${focus.slot}`}
              {focus.remoteNumber ? ` · ${focus.remoteNumber}` : ""}
            </p>
            <div className="row">
              {focus.state === "ringing" ? (
                phone.invitation ? (
                  <button className="answer" type="button" onClick={() => void phone.answer()}>
                    Answer
                  </button>
                ) : (
                  <p className="hint">The ring is still connecting. Answer shows here in a moment.</p>
                )
              ) : (
                <button type="button" onClick={() => phone.toggleMute()} disabled={!phone.session}>
                  {phone.muted ? "Unmute" : "Mute"}
                </button>
              )}
              <button className="danger" type="button" onClick={() => void finish(true)}>
                {focus.state === "ringing" ? "Decline" : "Hang up"}
              </button>
            </div>
            {focus.state === "ringing" ? null : (
              <>
                <p className="hint">How did this call go?</p>
                <div className="row">
                  {dispositions.map(([value, label]) => (
                    <button key={value} type="button" className={disposition === value ? "primary" : ""} onClick={() => setDisposition(value)}>
                      {label}
                    </button>
                  ))}
                </div>
                <label className="stack">
                  Note
                  <textarea value={note} placeholder="What should the next person know?" onChange={(event) => setNote(event.target.value)} />
                </label>
                <button type="button" onClick={() => void finish(false)}>
                  Save note
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <p className="hint">Type a number, then press Call. You call from {me.simNumber}.</p>
            <Dialpad
              value={digits}
              onChange={setDigits}
              onCall={() => void dial(false)}
              disabled={linesFull}
              callLabel={linesFull ? "Your line is busy" : "Call"}
            />
            {needsConfirm ? (
              <button className="primary" type="button" onClick={() => void dial(true)}>
                Yes, call this international number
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
        {customer ? (
          <>
            <h2 className="display">{customer.name}</h2>
            <p>{customer.mobile}</p>
            <p>{customer.city || "No city"} · {customer.orderRef || "No order"}</p>
            <p>{customer.notes}</p>
            <h3 className="display">Call history</h3>
            {history.length === 0 ? <p>No calls yet.</p> : null}
            {history.slice(0, 6).map((call) => (
              <p key={call.id}>
                {call.direction === "inbound" ? "Incoming" : "Outgoing"} · {formatTalk(talkSeconds(call.startedAt, call.endedAt, new Date()))} · {outcomeLabel(call.disposition)}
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
          <>
            <h2 className="display">Your calls</h2>
            {history.length === 0 ? <p className="hint">No calls yet.</p> : null}
            {history.slice(0, 8).map((call) => (
              <p key={call.id}>
                {call.direction === "inbound" ? "Incoming" : "Outgoing"} · {call.customer?.name || call.remoteNumber} ·{" "}
                {formatTalk(talkSeconds(call.startedAt, call.endedAt, new Date()))}
              </p>
            ))}
          </>
        )}
      </motion.aside>
    </main>
  );
}
