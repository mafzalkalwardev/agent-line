"use client";

import { useEffect, useRef, useState } from "react";
import { api, type AgentUser } from "./api";
import { ThemeToggle } from "./theme-toggle";

export function AgentUserMenu({ user, onSignOut }: { user: AgentUser; onSignOut: () => void }) {
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDoc(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("click", onDoc);
    return () => document.removeEventListener("click", onDoc);
  }, []);

  return (
    <div className="user-menu" ref={root}>
      <button type="button" className="user-menu-trigger" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className="user-menu-name">{user.displayName}</span>
        <span className="user-menu-chevron" aria-hidden>
          ▾
        </span>
      </button>
      {open ? (
        <div className="user-menu-panel stack">
          <ThemeToggle />
          <button
            type="button"
            disabled={signingOut}
            onClick={async () => {
              setSigningOut(true);
              try {
                await api("/api/logout", { method: "POST" });
                onSignOut();
              } finally {
                setSigningOut(false);
              }
            }}
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      ) : null}
    </div>
  );
}