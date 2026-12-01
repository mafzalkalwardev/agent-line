"use client";

import { useEffect, useRef, useState } from "react";
import { Registerer, SessionState, UserAgent, type Invitation, type Session } from "sip.js";
import { api } from "./api";

export type PhoneStatus = "starting" | "registered" | "down";

function peerConnection(session: Session): RTCPeerConnection | undefined {
  const handler = session.sessionDescriptionHandler as { peerConnection?: RTCPeerConnection } | undefined;
  return handler?.peerConnection;
}

export function usePhone(enabled = true) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const expectedRef = useRef("");
  const [status, setStatus] = useState<PhoneStatus>("starting");
  const [detail, setDetail] = useState("Connecting the browser phone");
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setStatus("down");
      setDetail("The board is live. Agents register the phone.");
      return;
    }
    let stopped = false;
    let userAgent: UserAgent | undefined;

    const watch = (next: Session) => {
      next.stateChange.addListener((state) => {
        if (state === SessionState.Established) {
          const connection = peerConnection(next);
          const audio = audioRef.current;
          if (connection && audio) {
            const stream = new MediaStream();
            connection.getReceivers().forEach((receiver) => {
              if (receiver.track) stream.addTrack(receiver.track);
            });
            audio.srcObject = stream;
            void audio.play().catch(() => undefined);
          }
          setSession(next);
          setInvitation(null);
        }
        if (state === SessionState.Terminated) {
          setSession((current) => (current === next ? null : current));
          setInvitation((current) => (current === next ? null : current));
          setMuted(false);
        }
      });
    };

    api<{ username: string; password: string; wssUrl: string }>("/api/me/sip")
      .then(async (creds) => {
        if (stopped) return;
        const host = new URL(creds.wssUrl).hostname;
        const uri = UserAgent.makeURI(`sip:${creds.username}@${host}`);
        if (!uri) throw new Error("The phone address is invalid.");
        userAgent = new UserAgent({
          uri,
          authorizationUsername: creds.username,
          authorizationPassword: creds.password,
          transportOptions: { server: creds.wssUrl },
          logLevel: "error",
          sessionDescriptionHandlerFactoryOptions: {
            peerConnectionConfiguration: { iceServers: [] },
          },
          delegate: {
            onInvite(incoming) {
              watch(incoming);
              const from = incoming.remoteIdentity.uri.user ?? "";
              if (expectedRef.current && from === expectedRef.current) {
                expectedRef.current = "";
                void incoming.accept({
                  sessionDescriptionHandlerOptions: { constraints: { audio: true, video: false } },
                });
                return;
              }
              setInvitation(incoming);
            },
          },
        });
        await userAgent.start();
        await new Registerer(userAgent).register();
        if (!stopped) {
          setStatus("registered");
          setDetail("Registered on the queue");
        }
      })
      .catch((reason: Error) => {
        if (stopped) return;
        setStatus("down");
        setDetail(
          `${reason.message} If this is the certificate, open the phone port once at https://127.0.0.1:8089/httpstatus and accept it.`,
        );
      });

    return () => {
      stopped = true;
      void userAgent?.stop();
    };
  }, [enabled]);

  return {
    audioRef,
    status,
    detail,
    invitation,
    session,
    muted,
    expectCaller(caller: string) {
      expectedRef.current = caller;
    },
    async answer() {
      if (!invitation) return;
      await invitation.accept({
        sessionDescriptionHandlerOptions: { constraints: { audio: true, video: false } },
      });
    },
    async hangUp() {
      const live = session ?? invitation;
      if (!live) return;
      if (live.state === SessionState.Established) await live.bye();
      else if (invitation) await invitation.reject();
    },
    toggleMute() {
      const connection = session ? peerConnection(session) : undefined;
      if (!connection) return;
      const next = !muted;
      connection.getSenders().forEach((sender) => {
        if (sender.track?.kind === "audio") sender.track.enabled = !next;
      });
      setMuted(next);
    },
  };
}
