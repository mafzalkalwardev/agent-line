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
  prime: () => void;
  listen: (callId: number) => Promise<void>;
  stop: () => void;
} {
  const [status, setStatus] = useState("");
  const generation = useRef(0);
  const socketRef = useRef<WebSocket | null>(null);
  const contextRef = useRef<AudioContext | null>(null);
  const headRef = useRef<PlayHead>({ next: 0 });
  const micRef = useRef<MediaStream | null>(null);
  const micStop = useRef<(() => void) | null>(null);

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
    setStatus(current.state === "running" ? "Sound is on in this browser." : "Press Hear the call. The phone stays connected.");
  }, [context]);

  const closeSocket = useCallback(() => {
    socketRef.current?.close();
    socketRef.current = null;
  }, []);

  const stop = useCallback(() => {
    generation.current += 1;
    closeSocket();
    micStop.current?.();
    micStop.current = null;
    micRef.current?.getTracks().forEach((track) => track.stop());
    micRef.current = null;
    void contextRef.current?.close();
    contextRef.current = null;
    setStatus("");
  }, [closeSocket]);

  const listen = useCallback(
    async (callId: number) => {
      const token = generation.current + 1;
      generation.current = token;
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
        if (current.state !== "running") {
          void current.resume();
          setStatus("Press Hear the call. The phone stays connected.");
        }
        playPcm(current, headRef.current, event.data);
      };
      socket.onopen = () => {
        if (generation.current !== token) return;
        void attachMic(current, socket, micRef, micStop, token, generation);
        setStatus(current.state === "running" ? "Sound is on in this browser. The call stays up until you end it." : "Press Hear the call. The phone stays connected.");
      };
      socket.onerror = () => {
        if (generation.current === token) setStatus("Browser audio is reconnecting. The phone call stays up.");
      };
    },
    [closeSocket, context],
  );

  return { status, prime, listen, stop };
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
