"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import {
  formatDeskClock,
  HEARTBEAT_EVERY_MS,
  presenceFromSignals,
  type DeskTimerSnapshot,
  type SegmentType,
} from "@/lib/desk-activity";

type Send = (action: "heartbeat" | "disconnect") => Promise<void>;

export function DeskTimer({ simSlot }: { simSlot: number | null }) {
  const [snap, setSnap] = useState<DeskTimerSnapshot | null>(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [tick, setTick] = useState(0);
  const [presence, setPresence] = useState<SegmentType>("active");
  const [onCall, setOnCall] = useState(false);
  const [error, setError] = useState("");
  const lastInput = useRef(Date.now());
  const onCallRef = useRef(false);
  const presenceRef = useRef<SegmentType>("active");
  const frozenRef = useRef<number | null>(null);
  const snapRef = useRef<DeskTimerSnapshot | null>(null);
  const receivedRef = useRef(0);
  const sendRef = useRef<Send>(async () => {});

  useEffect(() => {
    let stopped = false;
    let sending = false;

    const send: Send = async (action) => {
      if (action === "disconnect") {
        const body = JSON.stringify({ action: "disconnect" });
        const blob = new Blob([body], { type: "application/json" });
        if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon("/api/desk/activity", blob)) return;
        try {
          await fetch("/api/desk/activity", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body,
            keepalive: true,
            credentials: "same-origin",
          });
        } catch {
          // A missing beacon still ends the session when heartbeats stop.
        }
        return;
      }
      if (sending || stopped) return;
      const next = presenceFromSignals({
        lastInputAt: lastInput.current,
        now: Date.now(),
        onCall: onCallRef.current,
      });
      sending = true;
      try {
        const result = await api<{ session: DeskTimerSnapshot }>("/api/desk/activity", {
          method: "POST",
          body: JSON.stringify({ action: "heartbeat", presence: next, onCall: onCallRef.current }),
        });
        if (stopped) return;
        const session = result.session;
        snapRef.current = session;
        receivedRef.current = Date.now();
        setSnap(session);
        setReceivedAt(receivedRef.current);
        setError("");
        if (session.onCall) {
          onCallRef.current = true;
          setOnCall(true);
        }
        const shown: SegmentType = session.onCall ? "active" : next;
        if (shown === "idle") frozenRef.current = null;
        presenceRef.current = shown;
        setPresence(shown);
      } catch (reason) {
        if (!stopped) setError(reason instanceof Error ? reason.message : "Desk timer is not syncing.");
      } finally {
        sending = false;
      }
    };

    sendRef.current = send;
    void send("heartbeat");
    const heartbeat = window.setInterval(() => void send("heartbeat"), HEARTBEAT_EVERY_MS);
    const clock = window.setInterval(() => {
      const next = presenceFromSignals({
        lastInputAt: lastInput.current,
        now: Date.now(),
        onCall: onCallRef.current,
      });
      if (next !== presenceRef.current) {
        if (next === "idle") frozenRef.current = secondsAt(snapRef.current, receivedRef.current, Date.now());
        else frozenRef.current = null;
        presenceRef.current = next;
        setPresence(next);
        void send("heartbeat");
      }
      setTick(Date.now());
    }, 1000);
    const onHide = (event: PageTransitionEvent) => {
      if (event.persisted) return;
      void send("disconnect");
    };
    window.addEventListener("pagehide", onHide);
    return () => {
      stopped = true;
      window.clearInterval(heartbeat);
      window.clearInterval(clock);
      window.removeEventListener("pagehide", onHide);
    };
  }, []);

  useEffect(() => {
    const mark = () => {
      lastInput.current = Date.now();
      if (presenceRef.current === "idle") {
        frozenRef.current = null;
        presenceRef.current = "active";
        setPresence("active");
        void sendRef.current("heartbeat");
      }
    };
    const opts = { capture: true, passive: true } as const;
    window.addEventListener("pointerdown", mark, opts);
    window.addEventListener("pointermove", mark, opts);
    window.addEventListener("keydown", mark);
    window.addEventListener("touchstart", mark, opts);
    window.addEventListener("wheel", mark, opts);
    window.addEventListener("scroll", mark, opts);
    return () => {
      window.removeEventListener("pointerdown", mark, opts);
      window.removeEventListener("pointermove", mark, opts);
      window.removeEventListener("keydown", mark);
      window.removeEventListener("touchstart", mark, opts);
      window.removeEventListener("wheel", mark, opts);
      window.removeEventListener("scroll", mark, opts);
    };
  }, []);

  useEffect(() => {
    let cancel = false;
    async function poll() {
      try {
        const board = await api<{ channels: { slot: number; state: string }[] }>("/api/channels");
        const mine = board.channels.find((channel) => channel.slot === simSlot);
        const next = Boolean(mine && mine.state !== "idle");
        const changed = next !== onCallRef.current;
        onCallRef.current = next;
        if (!cancel) setOnCall(next);
        if (changed && next) {
          frozenRef.current = null;
          presenceRef.current = "active";
          setPresence("active");
          void sendRef.current("heartbeat");
        }
      } catch {
        // Keep the last line state. The server also treats an open call as activity.
      }
    }
    void poll();
    const id = window.setInterval(() => void poll(), 5000);
    return () => {
      cancel = true;
      window.clearInterval(id);
    };
  }, [simSlot]);

  const calling = onCall || snap?.onCall === true;
  const label = calling ? "On call" : presence === "idle" ? "Idle" : "Active";
  const running = calling || presence === "active";
  const seconds = running
    ? secondsAt(snap, receivedAt, tick || receivedAt)
    : frozenRef.current ?? (snap?.presence === "idle" ? snap.closedActiveSeconds : secondsAt(snap, receivedAt, tick || receivedAt));

  return (
    <div
      className={`desk-timer ${!running ? "is-idle" : ""} ${calling ? "is-call" : ""}`}
      role="timer"
      aria-label={`On desk ${formatDeskClock(seconds)}, ${label}`}
      title="Time on this login. The clock pauses when the desk is idle."
    >
      <span className="desk-timer-clock display">{formatDeskClock(seconds)}</span>
      <span className="desk-timer-state" aria-live="polite">{label}</span>
      {error ? <span className="desk-timer-state">{error}</span> : null}
    </div>
  );
}

function secondsAt(snap: DeskTimerSnapshot | null, receivedAt: number, now: number): number {
  if (!snap) return 0;
  if (!receivedAt || snap.presence === "idle") return snap.closedActiveSeconds;
  const serverNow = Date.parse(snap.serverNow) + Math.max(0, now - receivedAt);
  const started = Date.parse(snap.segmentStartedAt);
  return snap.closedActiveSeconds + Math.max(0, Math.floor((serverNow - started) / 1000));
}
