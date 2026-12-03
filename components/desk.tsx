"use client";

import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { DISPOSITION_KEYS, isEditableTarget } from "@/lib/desk-shortcuts";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { formatTalk, talkSeconds } from "@/lib/stats";
import { initialDeskFlow, reduceDeskFlow, selectActiveCall, selectCallStage } from "@/lib/desk-flow";
import { ApiError, api, type CallRecord, type Channel, type Customer } from "./api";
import { Dialpad } from "./dialpad";
import { SimLamp } from "./sim-lamp";
import { useAgent } from "./providers";
import { useCallAudio } from "./use-call-audio";

type StreamState = "connecting" | "live" | "reconnecting";

function clock(seconds: number): string {
  const safe = Math.max(0, seconds);
  return `${String(Math.floor(safe / 60)).padStart(2, "0")}:${String(safe % 60).padStart(2, "0")}`;
}

function outcomeLabel(value: string | null): string {
  if (value === "answered") return "Answered";
  if (value === "no_answer") return "No answer";
  if (value === "callback") return "Call back";
  if (value === "order_confirmed") return "Order confirmed";
  return "Open";
}

const dispositions = [
  ["answered", "Answered"],
  ["no_answer", "No answer"],
  ["callback", "Call back"],
  ["order_confirmed", "Order confirmed"],
] as const;

const emptyDraft = { name: "", city: "", orderRef: "", notes: "" };

export function Desk() {
  const me = useAgent();
  const reduce = useReducedMotion() === true;
  const params = useSearchParams();
  const routeCustomerId = params?.get("customer") ?? null;
  const [flow, dispatch] = useReducer(reduceDeskFlow, initialDeskFlow);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [customerHistory, setCustomerHistory] = useState<CallRecord[]>([]);
  const [customerLoading, setCustomerLoading] = useState(false);
  const [customerError, setCustomerError] = useState("");
  const [note, setNote] = useState("");
  const [disposition, setDisposition] = useState("");
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState(emptyDraft);
  const [digits, setDigits] = useState("");
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [stream, setStream] = useState<StreamState>("connecting");
  const [pbx, setPbx] = useState<"connecting" | "up" | "down">("connecting");
  const actionLock = useRef(false);
  const dialInputRef = useRef<HTMLInputElement>(null);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const browserAudio = useCallAudio();
  const { listen: listenCall, stop: stopCallAudio, prime: primeCallAudio } = browserAudio;
  const readyRef = useRef(flow.ready);

  useEffect(() => {
    readyRef.current = flow.ready;
  }, [flow.ready]);

  const refreshChannels = () =>
    api<{ channels: Channel[]; ami: "up" | "down" }>("/api/channels")
      .then((result) => {
        dispatch({ type: "channels.sync", channels: result.channels });
        setPbx(result.ami);
        setStream((current) => (current === "connecting" ? "live" : current));
      })
      .catch(() => undefined);

  useEffect(() => {
    void refreshChannels();
  }, []);

  useEffect(() => {
    if (me.role !== "agent" || flow.channels.length > 0) return;
    const timer = window.setInterval(() => void refreshChannels(), 3500);
    return () => window.clearInterval(timer);
  }, [me.role, flow.channels.length]);

  useEffect(() => {
    let mounted = true;
    let receivedSnapshot = false;
    let fallbackTimer: number | undefined;
    const source = new EventSource("/api/events");
    source.onopen = () => mounted && setStream("live");
    source.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data) as { channels?: Channel[]; ami?: "up" | "down" };
        if (payload.channels) {
          receivedSnapshot = true;
          dispatch({ type: "channels.sync", channels: payload.channels });
          setStream("live");
          if (fallbackTimer !== undefined) {
            window.clearInterval(fallbackTimer);
            fallbackTimer = undefined;
          }
        }
        if (payload.ami) setPbx(payload.ami);
      } catch {
        if (mounted) setMessage("The live line update was unreadable. Reconnecting…");
      }
    };
    source.onerror = () => {
      if (!mounted) return;
      setStream("reconnecting");
      if (!receivedSnapshot && fallbackTimer === undefined) {
        fallbackTimer = window.setInterval(() => {
          if (!mounted) return;
          void refreshChannels();
        }, 2000);
      }
    };
    return () => {
      mounted = false;
      if (fallbackTimer !== undefined) window.clearInterval(fallbackTimer);
      source.close();
    };
  }, []);

  useEffect(() => {
    if (me.role !== "agent") return;
    let mounted = true;
    let timer: number | undefined;
    const refreshCalls = async () => {
      try {
        const result = await api<{ calls: CallRecord[] }>("/api/calls");
        if (mounted) dispatch({ type: "calls.sync", calls: result.calls, simSlot: me.simSlot ?? null });
      } catch (error) {
        if (mounted && !readyRef.current) setMessage(error instanceof Error ? error.message : "Could not load calls.");
      } finally {
        if (mounted) timer = window.setTimeout(() => void refreshCalls(), 2200);
      }
    };
    void refreshCalls();
    return () => {
      mounted = false;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [me.role, me.simSlot]);

  const own = useMemo(
    () => (me.simSlot ? flow.channels.find((channel) => channel.slot === me.simSlot) : undefined),
    [flow.channels, me.simSlot],
  );
  const live = selectActiveCall(flow, me.simSlot ?? null);
  const stage = selectCallStage(flow, me.simSlot ?? null);
  const currentCallId = live?.id ?? own?.callId ?? null;
  const activeNumber = live?.remoteNumber || own?.remoteNumber || "";
  const incoming = stage === "incoming" || stage === "answering";
  const onCall = stage !== "loading" && stage !== "ready" && stage !== "incoming";
  const lineBoardReady = flow.channels.length > 0 && own !== undefined;
  const lineFree = lineBoardReady && own.state === "idle";
  const linesFull = flow.channels.length > 0 && flow.channels.every((channel) => channel.state !== "idle");
  const callStartedAt = live?.startedAt;

  useEffect(() => {
    const id = routeCustomerId;
    if (!id) return;
    let active = true;
    setCustomerLoading(true);
    setCustomerError("");
    void api<{ customer: Customer; calls: CallRecord[] }>(`/api/customers/${id}`)
      .then((result) => {
        if (!active) return;
        setCustomer(result.customer);
        setCustomerHistory(result.calls);
        setDigits((current) => current || result.customer.mobile);
      })
      .catch((error: Error) => active && setCustomerError(error.message))
      .finally(() => active && setCustomerLoading(false));
    return () => {
      active = false;
    };
  }, [routeCustomerId]);

  useEffect(() => {
    if (routeCustomerId || !activeNumber) return;
    let active = true;
    setCustomerError("");
    void api<{ customer: Customer | null }>(`/api/customers/lookup?number=${encodeURIComponent(activeNumber)}`)
      .then((result) => active && setCustomer(result.customer))
      .catch(() => active && setCustomer(null));
    return () => {
      active = false;
    };
  }, [activeNumber, routeCustomerId]);

  useEffect(() => {
    if (!customer || routeCustomerId) {
      setCustomerHistory([]);
      return;
    }
    let active = true;
    setCustomerLoading(true);
    void api<{ calls: CallRecord[] }>(`/api/calls?customerId=${customer.id}`)
      .then((result) => active && setCustomerHistory(result.calls))
      .catch((error: Error) => active && setCustomerError(error.message))
      .finally(() => active && setCustomerLoading(false));
    return () => {
      active = false;
    };
  }, [customer?.id]);

  useEffect(() => {
    setNote(live?.note ?? "");
    setDisposition(live?.disposition ?? "");
    setDraft(emptyDraft);
  }, [live?.id]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const hearId = stage === "active" && live ? live.id : null;
  useEffect(() => {
    if (hearId === null) {
      stopCallAudio();
      return;
    }
    void listenCall(hearId);
    return () => stopCallAudio();
  }, [hearId, listenCall, stopCallAudio]);

  async function dial(confirmInternational = false) {
    const number = digits.trim();
    if (actionLock.current || stage !== "ready" || !lineFree || number.length < 3) return;
    actionLock.current = true;
    dispatch({ type: "operation.start", kind: "dialing", callId: null });
    setMessage("");
    setNeedsConfirm(false);
    primeCallAudio();
    try {
      const placed = await api<{ call: CallRecord }> ("/api/calls", {
        method: "POST",
        body: JSON.stringify({ number, confirmInternational }),
      });
      dispatch({ type: "call.started", call: placed.call });
      setDigits("");
      setCustomer(placed.call.customer ?? null);
      setDraft(emptyDraft);
      setMessage("");
    } catch (error) {
      dispatch({ type: "operation.end" });
      if (error instanceof ApiError && error.code === "confirm_international") {
        setNeedsConfirm(true);
        setMessage(error.message);
      } else {
        setMessage(error instanceof Error ? error.message : "The call did not start.");
      }
    } finally {
      actionLock.current = false;
    }
  }

  async function answerIncoming() {
    if (actionLock.current || currentCallId === null || !incoming) return;
    actionLock.current = true;
    dispatch({ type: "operation.start", kind: "answering", callId: currentCallId });
    setMessage("");
    primeCallAudio();
    try {
      const result = await api<{ call: CallRecord }>(`/api/calls/${currentCallId}`, {
        method: "PATCH",
        body: JSON.stringify({ answer: true }),
      });
      dispatch({ type: "call.updated", call: result.call });
    } catch (error) {
      dispatch({ type: "operation.end" });
      setMessage(error instanceof Error ? error.message : "The call was not answered.");
    } finally {
      actionLock.current = false;
    }
  }

  async function finish(end: boolean) {
    if (actionLock.current || currentCallId === null) return;
    actionLock.current = true;
    dispatch({ type: "operation.start", kind: end ? "ending" : "saving", callId: currentCallId });
    setMessage("");
    try {
      const result = await api<{ call: CallRecord }>(`/api/calls/${currentCallId}`, {
        method: "PATCH",
        body: JSON.stringify({
          note,
          disposition: disposition || undefined,
          end,
          confirm: end,
          customerId: customer?.id,
        }),
      });
      dispatch({ type: end ? "call.ended" : "call.updated", call: result.call });
      setMessage(end ? "Call ended." : "Call details saved.");
      if (end) {
        setDigits("");
        stopCallAudio();
      }
    } catch (error) {
      dispatch({ type: "operation.end" });
      if (end && error instanceof ApiError && error.code === "hangup_pending") {
        try {
          const rows = await api<{ calls: CallRecord[] }>("/api/calls");
          dispatch({ type: "calls.sync", calls: rows.calls, simSlot: me.simSlot ?? null });
          const refreshed = rows.calls.find((row) => row.id === currentCallId);
          if (refreshed?.endedAt) {
            dispatch({ type: "call.ended", call: refreshed });
            stopCallAudio();
            setMessage("Call ended.");
            setDigits("");
            return;
          }
        } catch {
          // fall through to the generic error
        }
      }
      setMessage(error instanceof Error ? error.message : end ? "The call did not end." : "The call details were not saved.");
    } finally {
      actionLock.current = false;
    }
  }

  async function saveCustomer(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (actionLock.current) return;
    actionLock.current = true;
    dispatch({ type: "operation.start", kind: "saving", callId: currentCallId });
    setCustomerLoading(true);
    setCustomerError("");
    try {
      const result = await api<{ customer: Customer }>("/api/customers", {
        method: "POST",
        body: JSON.stringify({ ...draft, mobile: activeNumber, callId: currentCallId ?? undefined }),
      });
      setCustomer(result.customer);
      setDraft(emptyDraft);
    } catch (error) {
      setCustomerError(error instanceof Error ? error.message : "Customer could not be saved.");
    } finally {
      dispatch({ type: "operation.end" });
      actionLock.current = false;
      setCustomerLoading(false);
    }
  }

  const dialDisabled = !lineBoardReady || !lineFree || flow.operation !== null || linesFull || stream === "reconnecting";

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "?" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        if (!isEditableTarget(event.target)) {
          event.preventDefault();
          setShowShortcutHelp((open) => !open);
        }
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableTarget(event.target) && !(event.target instanceof HTMLInputElement && event.target.id === "dial-number")) {
        return;
      }
      const key = event.key;
      if (key === "/" || (key === "d" && !isEditableTarget(event.target))) {
        if (stage === "ready") {
          event.preventDefault();
          dialInputRef.current?.focus();
        }
        return;
      }
      if (key === "Enter" && stage === "ready" && digits.trim().length >= 3 && !dialDisabled) {
        if (!(event.target instanceof HTMLTextAreaElement)) {
          event.preventDefault();
          void dial(false);
        }
        return;
      }
      if (key === "Escape") {
        if (stage === "ready" && digits) {
          event.preventDefault();
          setDigits("");
          return;
        }
        if (incoming) {
          event.preventDefault();
          void finish(true);
          return;
        }
        if (stage === "dialing" || stage === "active" || stage === "reconciling") {
          event.preventDefault();
          void finish(true);
        }
        return;
      }
      if ((key === "a" || key === "A") && incoming && flow.operation === null) {
        event.preventDefault();
        void answerIncoming();
        return;
      }
      if ((key === "h" || key === "H") && (stage === "active" || stage === "dialing" || stage === "reconciling") && flow.operation === null) {
        event.preventDefault();
        void finish(true);
        return;
      }
      if (stage === "active" && DISPOSITION_KEYS[key] && !isEditableTarget(event.target)) {
        event.preventDefault();
        setDisposition(DISPOSITION_KEYS[key]);
        return;
      }
      if (stage === "ready" && !dialDisabled && /^[0-9*#]$/.test(key) && !isEditableTarget(event.target)) {
        event.preventDefault();
        setDigits((current) => `${current}${key}`.slice(0, 16));
        setNeedsConfirm(false);
      }
      if (stage === "ready" && key === "Backspace" && !isEditableTarget(event.target)) {
        event.preventDefault();
        setDigits((current) => current.slice(0, -1));
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [stage, digits, dialDisabled, incoming, flow.operation, dial, finish, answerIncoming]);

  if (me.role === "admin") {
    return (
      <main className="desk admin-desk">
        <section className="panel stack">
          <h1 className="display">Team and reports</h1>
          <p>Manage agents, lines, and call reports from one place.</p>
          <Link className="primary button-link" href="/admin">Open admin</Link>
          <Link href="/history">Review call history</Link>
        </section>
      </main>
    );
  }

  if (!me.simNumber) {
    return (
      <main className="desk admin-desk">
        <section className="panel stack">
          <h1 className="display">A line is needed</h1>
          <p>{me.displayName}, ask an admin to assign you a SIM line. Once assigned, this page becomes your call desk.</p>
          <Link href="/history">View your call history</Link>
        </section>
      </main>
    );
  }

  const statusText: Record<typeof stage, string> = {
    loading: "Connecting to the desk…",
    ready: stream === "live" ? "Ready" : "Checking line status",
    dialing: "Calling customer",
    incoming: "Incoming customer call",
    answering: "Connecting agent",
    active: "Connected",
    ending: "Ending call",
    reconciling: "Updating call status",
  };

  return (
    <main className="desk">
      <aside className="rack-panel panel stack" aria-label="Team phone lines">
        <div className="rack-header">
          <div><p className="eyebrow">Exchange</p><h2 className="display">SIM lines</h2></div>
          <span className={`connection-dot ${stream}`} aria-label={stream === "live" ? "Live line updates" : "Reconnecting live updates"} />
        </div>
        <p className="rack-summary">{flow.channels.filter((channel) => channel.state === "idle").length} of {flow.channels.length} lines free</p>
        <div className="rack">
          {flow.channels.map((channel) => (
            <SimLamp key={channel.slot} state={channel.state} mine={channel.slot === me.simSlot} slot={channel.slot}>
              <strong><span className="status-dot" />Line {channel.slot}{channel.isPrimary ? <span className="primary-mark">Primary</span> : null}</strong>
              <small>{channel.e164 || "Number not set"}</small>
              <small className="line-state">{channel.state === "idle" ? "Free" : channel.state === "ringing" ? (channel.direction === "inbound" ? "Incoming" : "Calling") : "On call"}</small>
              {channel.slot === me.simSlot ? <small>Your line · {me.displayName}</small> : channel.agentName ? <small>{channel.agentName}</small> : null}
            </SimLamp>
          ))}
          {flow.channels.length === 0 ? <p className="hint">Loading SIM lines…</p> : null}
        </div>
        <div className="stack system-status">
          <p><span className={`connection-dot ${stream}`} />Live updates: {stream === "live" ? "Connected" : stream === "connecting" ? "Connecting" : "Reconnecting"}</p>
          <p><span className={`connection-dot ${pbx}`} />Asterisk: {pbx === "up" ? "Connected" : pbx === "connecting" ? "Checking" : "Offline"}</p>
        </div>
        <Link className="button-link btn-quiet" href="/history">Recent calls</Link>
      </aside>

      <motion.section
        className={`ticket stack ${incoming ? "ticket-ringing" : stage === "active" ? "ticket-live" : ""}`}
        aria-live="polite"
        layout
        transition={{ duration: reduce ? 0 : 0.25, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="call-heading">
          <div>
            <p className="eyebrow">{incoming ? "Incoming call" : stage === "active" ? "Live call" : "Calling desk"}</p>
            <h1 className="display">
              {stage === "loading" ? "Loading your desk" : stage === "ready" ? "Ready to call" :
                stage === "reconciling" ? "Checking call status" :
                  stage === "answering" ? "Connecting your call" :
                    incoming ? `${customer?.name || activeNumber || "Customer"} is calling` :
                      stage === "ending" ? "Ending this call" :
                        stage === "active" ? `On a call with ${customer?.name || activeNumber || "customer"}` :
                          `Calling ${customer?.name || activeNumber || "customer"}`}
            </h1>
          </div>
          {stage === "active" && callStartedAt ? <time className="call-clock">{clock(talkSeconds(callStartedAt, null, now))}</time> : null}
        </div>
        <p className={`status-chip status-${stage}`}>{statusText[stage]} · Line {own?.slot ?? me.simSlot} · {me.simNumber}</p>

        {stage === "loading" ? <p className="hint">Connecting to Asterisk and loading your assigned line…</p> : null}
        {stage === "reconciling" ? <p className="hint">The call record and line status do not match yet. The call button will return when they agree.</p> : null}

        {stage === "ready" ? (
          <>
            <p className="hint">Enter a customer number. You’ll call from {me.simNumber}.</p>
            <Dialpad
              ref={dialInputRef}
              value={digits}
              onChange={(value) => {
                setDigits(value);
                setNeedsConfirm(false);
              }}
              onCall={() => void dial(false)}
              disabled={dialDisabled}
              callLabel={
                !lineBoardReady
                  ? "Loading lines…"
                  : linesFull
                    ? "All lines are busy"
                    : !lineFree
                      ? "Line in use"
                      : "Call customer"
              }
            />
            <details
              className="keyboard-help"
              open={showShortcutHelp}
              onToggle={(event) => setShowShortcutHelp(event.currentTarget.open)}
            >
              <summary>Keyboard shortcuts</summary>
              <ul>
                <li><kbd>0</kbd>–<kbd>9</kbd>, <kbd>*</kbd>, <kbd>#</kbd> — enter digits when not typing in a field</li>
                <li><kbd>Enter</kbd> — place call</li>
                <li><kbd>/</kbd> or <kbd>d</kbd> — focus number field</li>
                <li><kbd>Backspace</kbd> — delete last digit</li>
                <li><kbd>Esc</kbd> — clear number, decline, cancel, or hang up</li>
                <li><kbd>a</kbd> — answer incoming call</li>
                <li><kbd>h</kbd> — hang up / cancel outbound</li>
                <li><kbd>1</kbd>–<kbd>4</kbd> — set call result on a live call</li>
                <li><kbd>?</kbd> — show or hide this list</li>
              </ul>
            </details>
            {needsConfirm ? (
              <button className="primary btn-lg" type="button" disabled={flow.operation !== null} onClick={() => void dial(true)}>
                Confirm international call
              </button>
            ) : null}
          </>
        ) : null}

        {stage === "incoming" || stage === "answering" ? (
          <>
            <p className="call-number">{activeNumber}</p>
            <p className="hint">Incoming on {me.simNumber}</p>
            <div className="row call-actions">
              <button className="answer btn-lg" type="button" disabled={stage === "answering" || flow.operation !== null} onClick={() => void answerIncoming()}>
                {stage === "answering" ? "Connecting…" : "Answer"}
              </button>
              <button className="danger btn-lg" type="button" disabled={flow.operation !== null} onClick={() => void finish(true)}>
                Decline
              </button>
            </div>
          </>
        ) : null}

        {stage === "dialing" ? (
          <>
            <p className="call-number">{activeNumber || digits}</p>
            <p className="hint">Waiting for the customer’s phone to answer on {me.simNumber}.</p>
            <button className="danger btn-lg" type="button" disabled={flow.operation?.kind === "dialing" || flow.operation !== null} onClick={() => void finish(true)}>
              Cancel call
            </button>
          </>
        ) : null}

        {stage === "active" || stage === "ending" || stage === "reconciling" ? (
          <>
            <p className="call-number">{activeNumber}</p>
            <p className="hint">{stage === "active" ? `Connected through ${me.simNumber}` : statusText[stage]}</p>
            <div className="audio-status" aria-live="polite">
              <span>{browserAudio.status || "Call audio is available in this browser."}</span>
              <button type="button" className="btn-quiet" onClick={() => primeCallAudio()}>Enable sound</button>
            </div>
            <button className="danger hangup btn-lg" type="button" disabled={(stage !== "active" && stage !== "reconciling") || flow.operation !== null} onClick={() => void finish(true)}>
              {stage === "ending" ? "Hanging up…" : stage === "reconciling" ? "Retry Hang up" : "Hang up"}
            </button>
            {stage === "active" && live ? (
              <div className="call-notes stack">
                <div>
                  <p className="eyebrow">Call result</p>
                  <div className="row disposition-list" role="group" aria-label="Call result">
                    {dispositions.map(([value, label]) => (
                      <button
                        key={value}
                        className={disposition === value ? "primary choice-chip is-selected" : "choice-chip"}
                        type="button"
                        aria-pressed={disposition === value}
                        onClick={() => setDisposition(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="stack">
                  Call note
                  <textarea value={note} placeholder="Order, delivery, or follow-up details" onChange={(event) => setNote(event.target.value)} />
                </label>
                <button type="button" className="btn-quiet" disabled={flow.operation !== null} onClick={() => void finish(false)}>
                  {flow.operation?.kind === "saving" ? "Saving…" : "Save call details"}
                </button>
              </div>
            ) : null}
          </>
        ) : null}

        {message ? <p className={message === "Call ended." || message === "Call details saved." ? "success-message" : "error"} role="status">{message}</p> : null}
        {stream === "reconnecting" ? <p className="error" role="status">Live line updates are reconnecting. Existing call state is being kept safe.</p> : null}
      </motion.section>

      <motion.aside
        className="docket stack"
        initial={reduce ? false : { x: 20, opacity: 0 }}
        animate={{ x: 0, opacity: 1 }}
        transition={{ duration: reduce ? 0 : 0.2 }}
        key={customer?.id ?? activeNumber ?? "empty"}
      >
        <div className="crm-heading">
          <div>
            <p className="eyebrow">Customer record</p>
            <h2 className="display">{customer ? customer.name : activeNumber ? "New customer" : "Call workspace"}</h2>
          </div>
          <Link href="/customers">CRM</Link>
        </div>
        {customer ? (
          <>
            <p className="crm-phone">{customer.mobile}</p>
            <dl className="customer-facts">
              <div><dt>City</dt><dd>{customer.city || "Not added"}</dd></div>
              <div><dt>Order</dt><dd>{customer.orderRef || "Not added"}</dd></div>
            </dl>
            <p className="customer-notes">{customer.notes || "No customer notes yet."}</p>
            <div className="row crm-actions">
              <Link className="button-link" href={`/customers?edit=${customer.id}`}>Edit record</Link>
              <Link className="button-link" href={`/history?customer=${customer.id}`}>Call history</Link>
            </div>
            <h3 className="display section-heading">Recent calls</h3>
            {customerLoading ? <p className="hint">Loading customer history…</p> : null}
            {customerError ? <p className="error" role="status">{customerError}</p> : null}
            {!customerLoading && customerHistory.length === 0 ? <p className="hint">No previous calls.</p> : null}
            {customerHistory.slice(0, 5).map((call) => (
              <div className="history-item" key={call.id}>
                <span>{call.direction === "inbound" ? "Incoming" : "Outgoing"} · {outcomeLabel(call.disposition)}</span>
                <strong>{formatTalk(talkSeconds(call.startedAt, call.endedAt, now))}</strong>
              </div>
            ))}
          </>
        ) : activeNumber && currentCallId ? (
          <form className="stack" onSubmit={(event) => void saveCustomer(event)}>
            <p className="hint">Save this number to create its customer record.</p>
            <label className="stack">Name<input autoComplete="name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} required /></label>
            <label className="stack">City<input autoComplete="address-level2" value={draft.city} onChange={(event) => setDraft({ ...draft, city: event.target.value })} /></label>
            <label className="stack">Order reference<input value={draft.orderRef} onChange={(event) => setDraft({ ...draft, orderRef: event.target.value })} /></label>
            <label className="stack">Notes<textarea value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} /></label>
            {customerError ? <p className="error" role="status">{customerError}</p> : null}
            <button className="primary" type="submit" disabled={customerLoading || flow.operation !== null}>
              {customerLoading ? "Saving customer…" : "Save customer"}
            </button>
          </form>
        ) : (
          <>
            <p className="hint">Customer details and recent call history will appear here while you work.</p>
            <Link className="button-link" href="/customers">Search customers</Link>
            <h3 className="display section-heading">Recent calls</h3>
            {flow.calls.length === 0 ? <p className="hint">No calls yet.</p> : null}
            {flow.calls.slice(0, 7).map((call) => (
              <Link className="history-item" href={call.customer ? `/?customer=${call.customer.id}` : "/history"} key={call.id}>
                <span>{call.customer?.name || call.remoteNumber}<small>{call.direction === "inbound" ? "Incoming" : "Outgoing"} · {outcomeLabel(call.disposition)}</small></span>
                <strong>{formatTalk(talkSeconds(call.startedAt, call.endedAt, now))}</strong>
              </Link>
            ))}
          </>
        )}
      </motion.aside>
    </main>
  );
}
