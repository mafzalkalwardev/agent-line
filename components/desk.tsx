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
import { useCallAudio } from "./use-call-audio";
import { usePhone } from "./use-phone";

function clock(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const remain = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remain).padStart(2, "0")}`;
}

function outcomeLabel(value: string | null): string {
  if (value === "answered") return "Answered";
  if (value === "no_answer") return "No answer";
  if (value === "callback") return "Call back";
  if (value === "order_confirmed") return "Order confirmed";
  return "Still open";
}

function phoneLabel(status: string, detail: string, role: string): string {
  if (role !== "agent") return "You are signed in as admin. A line user takes the calls.";
  if (status === "registered") return "Ready to call.";
  if (status === "starting") return "You can call now.";
  if (detail.toLowerCase().includes("certificate")) {
    return "You can call now. The listening phone needs a one-time permission.";
  }
  return "You can call now. The SIM dials even while the listening phone is offline.";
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
  const browserAudio = useCallAudio();
  const { listen: listenCall, stop: stopCallAudio, prime: primeCallAudio } = browserAudio;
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
  const [live, setLive] = useState<CallRecord | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [ending, setEnding] = useState(false);
  const [holdDialpad, setHoldDialpad] = useState(false);
  const [pickedUp, setPickedUp] = useState(false);
  const [closedId, setClosedId] = useState<number | null>(null);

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
  const focus = (own && own.state !== "idle" ? own : undefined) ?? mine ?? (me.role === "agent" ? ringing : undefined) ?? null;
  const incoming = !holdDialpad && live?.direction === "inbound" && !pickedUp && focus?.state !== "busy";
  const onCall = !holdDialpad && !incoming && (Boolean(live) || focus?.state === "busy" || (focus?.state === "ringing" && focus.direction === "outbound"));
  const connected = focus?.state === "busy";
  const activeNumber = live?.remoteNumber || focus?.remoteNumber || "";
  const startedAt = live?.startedAt;

  useEffect(() => {
    const number = live?.remoteNumber || focus?.remoteNumber;
    if (!number) return;
    api<{ customer: Customer | null }>(`/api/customers/lookup?number=${encodeURIComponent(number)}`)
      .then((result) => setCustomer(result.customer))
      .catch(() => undefined);
  }, [live?.remoteNumber, focus?.remoteNumber]);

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

  useEffect(() => {
    if (!onCall && !incoming) return;
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, [onCall, incoming]);

  const hearCall = Boolean(live && !live.endedAt && (live.direction !== "inbound" || pickedUp));
  const hearId = hearCall ? live?.id : undefined;
  useEffect(() => {
    if (!hearId) {
      stopCallAudio();
      return;
    }
    void listenCall(hearId);
    return () => stopCallAudio();
  }, [hearId, listenCall, stopCallAudio]);

  useEffect(() => {
    if (!holdDialpad) return;
    if (!own || own.state === "idle") {
      const timer = window.setTimeout(() => setHoldDialpad(false), 800);
      return () => window.clearTimeout(timer);
    }
  }, [holdDialpad, own]);

  useEffect(() => {
    if (me.role !== "agent") return;
    void api<{ calls: CallRecord[] }>("/api/calls")
      .then((result) => {
        setHistory(result.calls);
        const open = result.calls.find((call) => !call.endedAt);
        if (open) setLive(open);
      })
      .catch(() => undefined);
  }, [me.role]);

  useEffect(() => {
    if (me.role !== "agent") return;
    const timer = window.setInterval(() => {
      void api<{ calls: CallRecord[] }>("/api/calls")
        .then((result) => {
          setHistory(result.calls);
          const open = result.calls.find((call) => !call.endedAt && call.id !== closedId);
          if (live && result.calls.find((call) => call.id === live.id)?.endedAt) {
            setLive(null);
            setPickedUp(false);
            setHoldDialpad(true);
            return;
          }
          if (open && open.direction === "inbound" && open.id !== live?.id) {
            setHoldDialpad(false);
            setPickedUp(false);
            setLive(open);
          }
        })
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [me.role, live, closedId]);

  async function dial(confirmInternational = false) {
    const number = digits.trim();
    if (number.length < 3) return;
    primeCallAudio();
    setMessage("");
    setNeedsConfirm(false);
    try {
      const placed = await api<{ call: CallRecord; sim: { e164: string } }>("/api/calls", {
        method: "POST",
        body: JSON.stringify({ number, confirmInternational }),
      });
      setHoldDialpad(false);
      setPickedUp(false);
      setClosedId(null);
      setLive(placed.call);
      setEnding(false);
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

  async function answerIncoming() {
    if (!live) return;
    primeCallAudio();
    setMessage("");
    try {
      await api(`/api/calls/${live.id}`, { method: "PATCH", body: JSON.stringify({ answer: true }) });
      setPickedUp(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The call was not answered.");
    }
  }

  async function finish(end: boolean) {
    const id = live?.id ?? focus?.callId;
    if (!id) return;
    if (end) {
      setEnding(true);
      setClosedId(id);
      setLive(null);
      setPickedUp(false);
      setHoldDialpad(true);
      setDigits("");
    }
    try {
      await api(`/api/calls/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ note, disposition: disposition || undefined, end, confirm: end, customerId: customer?.id }),
      });
      if (end) {
        await phone.hangUp();
        const rows = await api<{ calls: CallRecord[] }>("/api/calls");
        setHistory(rows.calls);
      }
    } catch (error) {
      setHoldDialpad(false);
      setMessage(error instanceof Error ? error.message : "The call did not end.");
    } finally {
      if (end) setEnding(false);
    }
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
        <p>{connected || pickedUp ? "On a call" : incoming ? "Incoming" : onCall ? "Calling" : "Free"}</p>
      </section>

      <section className={`ticket stack ${incoming ? "ticket-ringing" : onCall ? "ticket-live" : ""}`}>
        <p className="status-pill">{phoneLabel(phone.status, phone.detail, me.role)}</p>
        <h2 className="display">
          {incoming
            ? `${customer?.name || activeNumber || "Someone"} is calling`
            : connected || pickedUp
              ? `On a call with ${customer?.name || activeNumber || "a customer"}`
              : onCall
                ? `Calling ${customer?.name || activeNumber || "a customer"}`
                : "Ready to call"}
        </h2>
        {onCall || incoming ? (
          <>
            <p className="call-number">{activeNumber}</p>
            {startedAt ? <p className="call-clock">{clock(talkSeconds(startedAt, null, now))}</p> : null}
            <p className="hint">
              {incoming ? "Incoming" : connected || pickedUp ? "Connected" : "Calling"} on {me.simNumber}
            </p>
            {browserAudio.status ? <p className="hint">{browserAudio.status}</p> : null}
            {incoming ? null : (
              <button className="primary" type="button" onClick={() => primeCallAudio()}>
                Hear the call
              </button>
            )}
            <div className="row">
              {incoming ? (
                <button className="answer" type="button" onClick={() => void answerIncoming()}>
                  Answer
                </button>
              ) : null}
              <button className="danger hangup" type="button" disabled={ending} onClick={() => void finish(true)}>
                {ending ? "Hanging up" : incoming ? "Decline" : "Hang up"}
              </button>
            </div>
            {incoming ? null : (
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
        key={customer?.id ?? activeNumber ?? "empty"}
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
        ) : activeNumber && (onCall || incoming) ? (
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              void api<{ customer: Customer }>("/api/customers", {
                method: "POST",
                body: JSON.stringify({ ...draft, mobile: activeNumber, callId: live?.id ?? focus?.callId }),
              }).then((result) => setCustomer(result.customer));
            }}
          >
            <p>Unknown number {activeNumber}. Save them from this call.</p>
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
