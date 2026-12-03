"use client";

import { useCallback, useRef, useState } from "react";
import { audioUuid } from "@/lib/audio-id";

interface PlayHead {
  next: number;
}

type AudioCtor = typeof AudioContext;

function audioCtor(): AudioCtor | undefined {
  if (typeof window === "undefined") return undefined;
  return window.AudioContext || (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
}

export function useCallAudio(): {
  status: string;
  soundOn: boolean;
  prime: () => void;
  listen: (callId: number) => Promise<void>;
  startRingback: () => void;
  stopRingback: () => void;
  playEndTone: (kind: "busy" | "unreachable") => void;
  stop: () => void;
} {
  const [status, setStatus] = useState("");
  const [soundOn, setSoundOn] = useState(false);
  const generation = useRef(0);
  const socketRef = useRef<WebSocket | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const headRef = useRef<PlayHead>({ next: 0 });
  const micRef = useRef<MediaStream | null>(null);
  const micStop = useRef<(() => void) | null>(null);
  const ringbackStop = useRef<(() => void) | null>(null);
  const heardLiveAudio = useRef(false);
  const toneContextRef = useRef<AudioContext | null>(null);

  const context = useCallback(() => {
    const Ctor = audioCtor();
    if (!Ctor) return null;
    if (!contextRef.current || contextRef.current.state === "closed") contextRef.current = new Ctor();
    return contextRef.current;
  }, []);

  const prime = useCallback(() => {
    const current = context();
    if (!current) return;
    void current.resume();
    const buffer = current.createBuffer(1, 1, current.sampleRate);
    const blip = current.createBufferSource();
    blip.buffer = buffer;
    blip.connect(current.destination);
    blip.start();
    if (!micRef.current && navigator.mediaDevices?.getUserMedia) {
      void navigator.mediaDevices
        .getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false })
        .then((stream) => {
          if (micRef.current) {
            stream.getTracks().forEach((track) => track.stop());
            return;
          }
          micRef.current = stream;
        })
        .catch(() => undefined);
    }
    setSoundOn(current.state === "running");
    setStatus(current.state === "running" ? "Sound is on in this browser." : "");
  }, [context]);

  const closeSocket = useCallback(() => {
    socketRef.current?.close();
    socketRef.current = null;
  }, []);

  const stopRingback = useCallback(() => {
    ringbackStop.current?.();
    ringbackStop.current = null;
  }, []);

  const startRingback = useCallback(() => {
    stopRingback();
    const current = context();
    if (!current) return;
    void current.resume();
    ringbackStop.current = playRingback(current);
    setSoundOn(true);
    setStatus("Ringing tone in this browser until the line connects.");
  }, [context, stopRingback]);

  const stop = useCallback(() => {
    generation.current += 1;
    stopRingback();
    closeSocket();
    micStop.current?.();
    micStop.current = null;
    micRef.current?.getTracks().forEach((track) => track.stop());
    micRef.current = null;
    void contextRef.current?.close();
    contextRef.current = null;
    heardLiveAudio.current = false;
    setSoundOn(false);
    setStatus("");
  }, [closeSocket, stopRingback]);

  const listen = useCallback(
    async (callId: number) => {
      const token = generation.current + 1;
      generation.current = token;
      heardLiveAudio.current = false;
      closeSocket();
      const current = context();
      if (!current) {
        setStatus("This browser cannot play the call.");
        return;
      }
      headRef.current = { next: 0 };
      await current.resume();
      if (generation.current !== token) return;
      const socket = new WebSocket(`${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/call-audio?call=${audioUuid(callId)}`);
      socket.binaryType = "arraybuffer";
      socketRef.current = socket;
      socket.onmessage = (event) => {
        if (generation.current !== token || !(event.data instanceof ArrayBuffer)) return;
        if (!heardLiveAudio.current && pcmHasVoice(event.data)) {
          heardLiveAudio.current = true;
          stopRingback();
        }
        if (current.state !== "running") {
          void current.resume();
          setStatus("Press Hear the call. The phone stays connected.");
        }
        playPcm(current, headRef.current, event.data);
      };
      socket.onopen = () => {
        if (generation.current !== token) return;
        void attachMic(current, socket, micRef, micStop, token, generation);
        setSoundOn(current.state === "running");
        setStatus(
          current.state === "running"
            ? "Sound is on in this browser. The call stays up until you end it."
            : "",
        );
      };
      socket.onerror = () => {
        if (generation.current === token) setStatus("Browser audio is reconnecting. The phone call stays up.");
      };
    },
    [closeSocket, context, stopRingback],
  );

  // Busy/unreachable play after the call has ended, when stop() has already
  // closed the call's AudioContext, so they use their own short-lived one.
  const playEndTone = useCallback((kind: "busy" | "unreachable") => {
    const Ctor = audioCtor();
    if (!Ctor) return;
    void toneContextRef.current?.close();
    const tone = new Ctor();
    toneContextRef.current = tone;
    const seconds = playCadence(tone, kind === "busy" ? 0.5 : 0.25, kind === "busy" ? 4 : 8);
    window.setTimeout(() => {
      if (toneContextRef.current === tone) toneContextRef.current = null;
      void tone.close();
    }, seconds * 1000 + 300);
  }, []);

  return { status, soundOn, prime, listen, startRingback, stopRingback, playEndTone, stop };
}

/** Busy (0.5 s on/off) or unreachable/reorder (0.25 s on/off) at 480+620 Hz. Returns length in seconds. */
function playCadence(context: AudioContext, step: number, cycles: number): number {
  const gain = context.createGain();
  gain.gain.value = 0.12;
  gain.connect(context.destination);
  void context.resume();
  const start = context.currentTime + 0.05;
  for (let cycle = 0; cycle < cycles; cycle += 1) {
    const on = start + cycle * step * 2;
    for (const freq of [480, 620]) {
      const osc = context.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(gain);
      osc.start(on);
      osc.stop(on + step);
    }
  }
  return cycles * step * 2;
}

/** Classic ringback: ~1s tone, ~3s pause (loops until stop). */
function playRingback(context: AudioContext): () => void {
  const gain = context.createGain();
  gain.gain.value = 0.12;
  gain.connect(context.destination);
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const burst = () => {
    if (cancelled || context.state === "closed") return;
    const start = context.currentTime;
    for (const freq of [440, 480]) {
      const osc = context.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      osc.connect(gain);
      osc.start(start);
      osc.stop(start + 1.05);
    }
    timer = setTimeout(burst, 4000);
  };
  void context.resume();
  burst();
  return () => {
    cancelled = true;
    if (timer !== undefined) clearTimeout(timer);
    gain.disconnect();
  };
}

function pcmHasVoice(pcm: ArrayBuffer): boolean {
  const samples = new Int16Array(pcm);
  for (let i = 0; i < samples.length; i += 8) {
    if (Math.abs(samples[i] ?? 0) > 900) return true;
  }
  return false;
}

async function attachMic(
  context: AudioContext,
  socket: WebSocket,
  micRef: { current: MediaStream | null },
  micStop: { current: (() => void) | null },
  token: number,
  generation: { current: number },
): Promise<void> {
  const started = Date.now();
  while (!micRef.current && Date.now() - started < 4000) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (generation.current !== token) return;
  }
  const stream = micRef.current;
  if (!stream || generation.current !== token) return;
  try {
    await context.audioWorklet.addModule("/pcm-worklet.js");
    if (generation.current !== token) return;
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, "pcm-down");
    node.port.onmessage = (event) => {
      if (generation.current !== token || socket.readyState !== WebSocket.OPEN) return;
      if (event.data instanceof ArrayBuffer) socket.send(event.data);
    };
    source.connect(node);
    micStop.current = () => {
      source.disconnect();
      node.port.onmessage = null;
      node.disconnect();
    };
  } catch {
    // The call still stays up. The handset hears the comfort tone.
  }
}

function playPcm(context: AudioContext, head: PlayHead, pcm: ArrayBuffer): void {
  const samples = new Int16Array(pcm);
  if (samples.length === 0 || context.state === "closed") return;
  const ratio = context.sampleRate / 8000;
  const length = Math.max(1, Math.floor(samples.length * ratio));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const out = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    const pos = i / ratio;
    const left = Math.floor(pos);
    const right = Math.min(left + 1, samples.length - 1);
    const mix = pos - left;
    const a = (samples[left] ?? 0) / 32768;
    const b = (samples[right] ?? 0) / 32768;
    const louder = (a + (b - a) * mix) * 2;
    out[i] = Math.max(-1, Math.min(1, louder));
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  if (head.next < context.currentTime || head.next > context.currentTime + 0.35) head.next = context.currentTime + 0.06;
  source.start(head.next);
  head.next += buffer.duration;
}
