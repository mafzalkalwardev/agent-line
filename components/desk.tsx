"use client";

import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import { DISPOSITION_KEYS, isEditableTarget } from "@/lib/desk-shortcuts";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import { hangupFailureMessage } from "@/lib/desk-errors";
import { instantCallFailureHint, isInstantFailedOutbound } from "@/lib/instant-call-failure";
import { lineSignalMessage, toneForSignal, type LineSignal, type LineSignalState } from "@/lib/line-signal";
import { formatTalk, talkSeconds } from "@/lib/stats";
import { verifiedTalkSeconds } from "@/lib/talk-time";
import { initialDeskFlow, reduceDeskFlow, selectActiveCall, selectCallStage } from "@/lib/desk-flow";
import { ApiError, api, type CallRecord, type Channel, type Customer } from "./api";
import { Dialpad } from "./dialpad";
import { useAgent } from "./providers";
import { useCallAudio } from "./use-call-audio";
import { AgentStatusBar } from "./agent-status-bar";
import { CallResultBadge } from "./ui/call-result-badge";
import { formatFriendlyDateTime } from "@/lib/format-call-time";
import type { PbxState, StreamState } from "./desk-types";
import { LineRack } from "./line-rack";
import { RecentCallRow } from "./ui/recent-call-row";


const dispositions = [
  ["answered", "Answered"],
  ["no_answer", "No answer"],
  ["callback", "Call back"],
  ["order_confirmed", "Order confirmed"],
] as const;

const callOutcomes = [
  ["confirmed", "Confirmed"],
  ["on_hold", "On hold"],
  ["cancelled", "Cancelled"],
] as const;

function DeskAudioStatus({
  soundOn,
  status,
  idleHint,
  onEnable,
}: {
  soundOn: boolean;
  status: string;
  idleHint: string;
  onEnable: () => void;
}) {
  return (
    <div className="audio-status" aria-live="polite">
      {soundOn ? (
        <span>{status || "Sound is on in this browser."}</span>
      ) : (
        <>
          <span>{status || idleHint}</span>
          <button type="button" className="btn-quiet" onClick={onEnable}>
            Enable sound
          </button>
        </>
      )}
    </div>
  );
}

const emptyDraft = { name: "", city: "", orderRef: "", notes: "" };

export function Desk() {
  const me = useAgent();
  const reduce = useReducedMotion() === true;
  const params = useSearchParams();
  const routeCustomerId = params?.get("customer") ?? null;
  const routeDial = params?.get("dial") ?? null;
  const [flow, dispatch] = useReducer(reduceDeskFlow, initialDeskFlow);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [customerHistory, setCustomerHistory] = useState<CallRecord[]>([]);
  const [customerLoading, setCustomerLoading] = useState(false);
  const [customerError, setCustomerError] = useState("");
  const [note, setNote] = useState("");
  const [disposition, setDisposition] = useState("");
  const [outcome, setOutcome] = useState("");
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState(emptyDraft);
  const [digits, setDigits] = useState("");
  const [needsConfirm, setNeedsConfirm] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [stream, setStream] = useState<StreamState>("connecting");
  const [pbx, setPbx] = useState<PbxState>("connecting");
  const [trunkMode, setTrunkMode] = useState<string | null>(null);
  const [shopPhoneRegistered, setShopPhoneRegistered] = useState<boolean | null>(null);
  const [gatewayPhoneSlots, setGatewayPhoneSlots] = useState<number[]>([]);
  const [phoneSlots, setPhoneSlots] = useState<number[] | null>(null);
  const [lineSignals, setLineSignals] = useState<Record<number, LineSignalState>>({});
  const actionLock = useRef(false);
  const lastDialCallId = useRef<number | null>(null);
  const dialInputRef = useRef<HTMLInputElement>(null);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const [reconcileOfferRecovery, setReconcileOfferRecovery] = useState(false);
  const [boardError, setBoardError] = useState("");
  const browserAudio = useCallAudio();
  const {
    listen: listenCall,
    stop: stopCallAudio,
    prime: primeCallAudio,
    startRingback,
    stopRingback,
    playEndTone,
  } = browserAudio;
  const readyRef = useRef(flow.ready);

  useEffect(() => {
    readyRef.current = flow.ready;
  }, [flow.ready]);

  const refreshChannels = () =>
    api<{
      channels: Channel[];
      ami: "up" | "down";
      trunkMode?: string;
      shopPhoneRegistered?: boolean | null;
      gatewayPhoneSlots?: number[];
      phoneSlots?: number[];
    }>(
      "/api/channels",
    )
      .then((result) => {
        dispatch({ type: "channels.sync", channels: result.channels });
        setPbx(result.ami);
        if (result.trunkMode) setTrunkMode(result.trunkMode);
        if (result.shopPhoneRegistered !== undefined) setShopPhoneRegistered(result.shopPhoneRegistered ?? null);
        if (result.gatewayPhoneSlots) setGatewayPhoneSlots(result.gatewayPhoneSlots);
        if (result.phoneSlots) setPhoneSlots(result.phoneSlots);
        setBoardError("");
        setStream((current) => (current === "connecting" ? "live" : current));
      })
      .catch((error: unknown) => {
        if (error instanceof ApiError && error.code === "signed_out_elsewhere") return;
        setBoardError(error instanceof Error ? error.message : "Could not load your line.");
      });

  useEffect(() => {
    void refreshChannels();
  }, []);

  useEffect(() => {
    if (!routeDial) return;
    setDigits(decodeURIComponent(routeDial));
  }, [routeDial]);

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
        const payload = JSON.parse(event.data) as {
          event?: string;
          code?: string;
          message?: string;
          channels?: Channel[];
          ami?: "up" | "down";
          trunkMode?: string;
          shopPhoneRegistered?: boolean | null;
          gatewayPhoneSlots?: number[];
          phoneSlots?: number[];
          lineSignals?: LineSignal[];
        };
        if (payload.code === "signed_out_elsewhere" || payload.event === "signed_out") {
          window.dispatchEvent(
            new CustomEvent("agent-line-signed-out", {
              detail: payload.code === "signed_out_elsewhere" ? payload.message ?? "" : "",
            }),
          );
          source.close();
          return;
        }
        if (payload.lineSignals) {
          setLineSignals(Object.fromEntries(payload.lineSignals.map((signal) => [signal.callId, signal.state])));
        }
        if (payload.channels) {
          receivedSnapshot = true;
          dispatch({ type: "channels.sync", channels: payload.channels });
          setStream("live");
          if (payload.trunkMode) setTrunkMode(payload.trunkMode);
          if (payload.shopPhoneRegistered !== undefined) setShopPhoneRegistered(payload.shopPhoneRegistered ?? null);
          if (payload.gatewayPhoneSlots) setGatewayPhoneSlots(payload.gatewayPhoneSlots);
          if (payload.phoneSlots) setPhoneSlots(payload.phoneSlots);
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
    setOutcome(live?.outcome ?? "");
    setDraft(emptyDraft);
  }, [live?.id]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const id = lastDialCallId.current;
    if (id === null) return;
    const call = flow.calls.find((row) => row.id === id);
    if (!call?.endedAt) return;
    const signal = lineSignals[id] ?? call.lineSignal ?? undefined;
    const tone = toneForSignal(signal);
    if (tone === "busy" || tone === "unreachable") {
      // Voice SIP Agent does not pass the network's own busy tone through.
      playEndTone(tone);
      setMessage(lineSignalMessage(signal));
    } else if (signal === "no_answer") {
      setMessage(lineSignalMessage(signal));
    } else if (isInstantFailedOutbound(call)) {
      setMessage(instantCallFailureHint(trunkMode));
    }
    lastDialCallId.current = null;
  }, [flow.calls, trunkMode, lineSignals, playEndTone]);

  useEffect(() => {
    if (stage !== "reconciling") {
      setReconcileOfferRecovery(false);
      return;
    }
    const timer = window.setTimeout(() => setReconcileOfferRecovery(true), 18_000);
    return () => window.clearTimeout(timer);
  }, [stage]);

  async function recoverDesk() {
    dispatch({ type: "operation.end" });
    try {
      const rows = await api<{ calls: CallRecord[] }>("/api/calls");
      dispatch({ type: "calls.sync", calls: rows.calls, simSlot: me.simSlot ?? null });
      await refreshChannels();
    } catch {
      // still clear local state below
    }
    dispatch({ type: "call.clearActive" });
    setDigits("");
    stopCallAudio();
    setMessage("Returned to the dial pad. If a call is still up, check the phone.");
    setReconcileOfferRecovery(false);
  }

  const hearId =
    live && !live.endedAt && (stage === "active" || stage === "dialing" || stage === "incoming" || stage === "answering")
      ? live.id
      : null;
  useEffect(() => {
    if (hearId === null) {
      stopRingback();
      stopCallAudio();
      return;
    }
    void listenCall(hearId);
    return () => {
      stopRingback();
      stopCallAudio();
    };
  }, [hearId, listenCall, stopCallAudio, stopRingback]);

  const liveSignal = live ? (lineSignals[live.id] ?? live.lineSignal ?? undefined) : undefined;
  // Infinix: ring only once the phone reports SIP 180 (the callee is really
  // ringing) and stop on answer. Other trunks keep ringing while dialing.
  const ringNow =
    stage === "incoming" ||
    (stage === "dialing" && (trunkMode !== "infinix" || liveSignal === "ringing"));
  useEffect(() => {
    if (stage === "dialing" || stage === "incoming") primeCallAudio();
  }, [stage, primeCallAudio]);
  useEffect(() => {
    if (ringNow) {
      startRingback();
      return () => stopRingback();
    }
    if (stage !== "active" || liveSignal === "answered") stopRingback();
  }, [ringNow, stage, liveSignal, startRingback, stopRingback]);

  async function dial(confirmInternational = false) {
    const number = digits.trim();
    if (actionLock.current || stage !== "ready" || !lineFree || number.length < 3) return;
    if (flow.operation) return;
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
      lastDialCallId.current = placed.call.id;
      setDigits("");
      setCustomer(placed.call.customer ?? null);
      setDraft(emptyDraft);
      if (isInstantFailedOutbound(placed.call)) {
        setMessage(instantCallFailureHint(trunkMode));
      } else {
        setMessage("");
      }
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
          outcome: end ? outcome || undefined : outcome ? outcome : undefined,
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
      setMessage(end ? hangupFailureMessage(error) : error instanceof ApiError ? error.message : "The call details were not saved.");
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

  const dialDisabled =
    !lineBoardReady || !lineFree || flow.operation !== null || linesFull || stream === "reconnecting" || pbx === "down";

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
          <Link className="primary button-link" href="/admin/overview">Open admin</Link>
          <Link href="/history">Review call history</Link>
        </section>
      </main>
    );
  }

  if (me.simSlot && phoneSlots && !phoneSlots.includes(me.simSlot)) {
    return (
      <main className="desk admin-desk">
        <section className="panel stack">
          <h1 className="display">Your line isn't connected</h1>
          <p>Line {me.simSlot} has no gateway phone, so a call would fail immediately. Ask an admin to add that phone or assign you a line that exists.</p>
          <Link href="/history">View your call history</Link>
          <Link href="/agent/reports">My call summary</Link>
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
          <Link href="/agent/reports">My call summary</Link>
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

  const connectionIssue =
    stream !== "live"
      ? "Live updates are reconnecting. Calling is paused until the feed recovers."
      : boardError && !lineBoardReady
        ? boardError
        : !lineBoardReady
          ? "Your line has not finished loading."
          : pbx === "down"
          ? "Asterisk is offline on the server."
          : trunkMode === "infinix" && shopPhoneRegistered === false && !gatewayPhoneSlots.includes(me.simSlot ?? -1)
            ? "Shop phone is offline. Open Voice SIP Agent on the Infinix phone and check the laptop link before dialing."
            : !lineFree && stage === "ready"
              ? `Line ${own?.slot ?? me.simSlot} is in use.`
              : null;

  return (
    <main className="desk agent-workspace">
      <LineRack
        channels={flow.channels}
        mySlot={me.simSlot ?? null}
        myName={me.displayName}
        stream={stream}
        pbx={pbx}
        trunkMode={trunkMode}
        shopPhoneRegistered={shopPhoneRegistered}
        gatewayLine={gatewayPhoneSlots.includes(me.simSlot ?? -1)}
      />

      <motion.section
        className={`ticket stack ${incoming ? "ticket-ringing" : stage === "active" ? "ticket-live" : ""}`}
        aria-live="polite"
        layout
        transition={{ duration: reduce ? 0 : 0.25, ease: [0.22, 1, 0.36, 1] }}
      >
        <motion.div className="call-heading-row">
          <AgentStatusBar
            stage={stage}
            lineLabel={`Line ${own?.slot ?? me.simSlot ?? "—"} · ${me.simNumber}`}
            numberLabel={
              stage === "ready"
                ? digits || "Enter number"
                : customer?.name || activeNumber || digits || "—"
            }
            connectionIssue={connectionIssue}
          />
          <div className="call-heading-actions">
            {stage === "active" && live?.answeredAt ? (
              <time className="call-clock text-nowrap">
                {formatTalk(verifiedTalkSeconds(live.answeredAt, null, now))}
              </time>
            ) : stage === "dialing" || stage === "incoming" || (stage === "active" && !live?.answeredAt) ? (
              <span className="call-clock text-nowrap">Ringing</span>
            ) : null}
            <button
              type="button"
              className="btn-quiet shortcut-trigger"
              aria-expanded={showShortcutHelp}
              aria-label="Keyboard shortcuts"
              onClick={() => setShowShortcutHelp((open) => !open)}
            >
              ?
            </button>
          </div>
        </motion.div>
        {showShortcutHelp ? (
          <div className="keyboard-help-popover stack">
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
          </div>
        ) : null}

        {stage === "reconciling" ? (
          <div className="stack">
            <p className="hint">The call record and line status do not match yet.</p>
            {reconcileOfferRecovery ? (
              <button type="button" className="primary btn-lg" onClick={() => void recoverDesk()}>
                Return to dial pad
              </button>
            ) : (
              <p className="hint">Updating… you can return to the dial pad if this lasts more than a few seconds.</p>
            )}
          </div>
        ) : null}

        {stage === "ready" ? (
          <>
            <div className="dialpad-wrap">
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
                  boardError && !lineBoardReady
                    ? "Line unavailable"
                    : !lineBoardReady
                      ? "Loading your line…"
                      : pbx === "down"
                        ? "PBX offline"
                        : !lineFree || linesFull
                          ? "Line in use"
                          : "Call customer"
                }
              />
            </div>
            {needsConfirm ? (
              <button className="primary btn-lg" type="button" disabled={flow.operation !== null} onClick={() => void dial(true)}>
                Confirm international call
              </button>
            ) : null}
          </>
        ) : null}

        {stage === "incoming" || stage === "answering" ? (
          <>
            <p className="call-number incoming-hero">{activeNumber}</p>
            <p className="hint">{customer?.name ? `Customer: ${customer.name}` : "Unknown caller"} · Line {me.simNumber}</p>
            <div className="row call-actions incoming-actions">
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
            <DeskAudioStatus
              soundOn={browserAudio.soundOn}
              status={browserAudio.status}
              idleHint="Ring tone plays in this browser while the customer’s phone rings."
              onEnable={() => primeCallAudio()}
            />
            <button className="danger btn-lg" type="button" disabled={flow.operation?.kind === "dialing" || flow.operation !== null} onClick={() => void finish(true)}>
              Cancel call
            </button>
          </>
        ) : null}

        {stage === "active" || stage === "ending" || stage === "reconciling" ? (
          <>
            <p className="call-number">{activeNumber}</p>
            <p className="hint">{stage === "active" ? `Connected through ${me.simNumber}` : statusText[stage]}</p>
            <DeskAudioStatus
              soundOn={browserAudio.soundOn}
              status={browserAudio.status}
              idleHint="Enable sound to hear ringing and the call."
              onEnable={() => primeCallAudio()}
            />
            <div className="row in-call-tools" role="group" aria-label="In-call controls">
              <button type="button" className="btn-quiet" disabled title="Hold is not available on this desk yet.">
                Hold
              </button>
              <button type="button" className="btn-quiet" disabled title="Mute is not available on this desk yet.">
                Mute
              </button>
            </div>
            <button className="danger hangup btn-lg" type="button" disabled={(stage !== "active" && stage !== "reconciling") || flow.operation !== null} onClick={() => void finish(true)}>
              {stage === "ending" ? "Hanging up…" : stage === "reconciling" ? "Retry Hang up" : "Hang up"}
            </button>
            {stage === "active" && live ? (
              <div className="call-notes stack">
                <div>
                  <p className="eyebrow">Line result (legacy)</p>
                  <div className="row disposition-list" role="group" aria-label="Line result">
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
                <div>
                  <p className="eyebrow">Call outcome</p>
                  <p className="hint">Separate from the line result and from Hold.</p>
                  <div className="row disposition-list" role="group" aria-label="Call outcome">
                    {callOutcomes.map(([value, label]) => (
                      <button
                        key={value}
                        className={outcome === value ? "primary choice-chip is-selected" : "choice-chip"}
                        type="button"
                        aria-pressed={outcome === value}
                        onClick={() => setOutcome(value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {!outcome ? <p className="hint">Not set — choose when you hang up or save.</p> : null}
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
        <h2 className="display crm-docket-title">
          {customer ? customer.name : activeNumber ? "New customer" : "Call workspace"}
        </h2>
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
              <RecentCallRow
                key={call.id}
                number={call.remoteNumber}
                duration={formatTalk(talkSeconds(call.startedAt, call.endedAt, now))}
                time={formatFriendlyDateTime(call.startedAt, now)}
                badge={<CallResultBadge disposition={call.disposition} endedAt={call.endedAt} callStatus={call.callStatus} />}
              />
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
              <RecentCallRow
                key={call.id}
                number={call.customer?.name || call.remoteNumber}
                duration={formatTalk(talkSeconds(call.startedAt, call.endedAt, now))}
                time={formatFriendlyDateTime(call.startedAt, now)}
                badge={<CallResultBadge disposition={call.disposition} endedAt={call.endedAt} callStatus={call.callStatus} />}
                onClick={() => setDigits(call.remoteNumber.replace(/\s/g, ""))}
              />
            ))}
          </>
        )}
      </motion.aside>
    </main>
  );
}
