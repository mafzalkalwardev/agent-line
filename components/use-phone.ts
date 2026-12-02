"use client";

import { useEffect, useRef, useState } from "react";

export type PhoneStatus = "starting" | "registered" | "down";

export function usePhone(enabled = true) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [status, setStatus] = useState<PhoneStatus>("starting");
  const [detail, setDetail] = useState("Ready");

  useEffect(() => {
    if (!enabled) {
      setStatus("down");
      setDetail("The board is live.");
      return;
    }
    setStatus("registered");
    setDetail("Ready");
  }, [enabled]);

  return {
    audioRef,
    status,
    detail,
    invitation: null,
    session: null,
    muted: false,
    expectCaller(_caller: string) {},
    async answer() {},
    async hangUp() {},
    toggleMute() {},
  };
}
