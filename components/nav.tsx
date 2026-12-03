"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { api, type AgentUser } from "./api";
import { ThemeToggle } from "./theme-toggle";

const links = [
  { href: "/", label: "Calls" },
  { href: "/customers", label: "Customers" },
  { href: "/history", label: "History" },
];

export function Nav({ user, onSignOut }: { user: AgentUser; onSignOut: () => void }) {
  const pathname = usePathname();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState("");
  return (
    <header className="topbar">
      <div>
        <p className="display wordmark">
          Agent Line
          <span>Order desk</span>
        </p>
      </div>
      <nav className="topbar-nav" aria-label="Main">
        {links.map((link) => (
          <Link key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined}>
            {link.label}
          </Link>
        ))}
        {user.role === "admin" ? (
          <Link href="/admin" aria-current={pathname === "/admin" ? "page" : undefined}>
            Admin
          </Link>
        ) : null}
        <ThemeToggle />
        <button
          className="text-button"
          type="button"
          disabled={signingOut}
          aria-label={`Sign out ${user.displayName}`}
          onClick={async () => {
            setSigningOut(true);
            setError("");
            try {
              await api("/api/logout", { method: "POST" });
              onSignOut();
            } catch (reason) {
              setError(reason instanceof Error ? reason.message : "Sign out failed. Try again.");
              setSigningOut(false);
            }
          }}
        >
          {signingOut ? "Signing out…" : `Sign out · ${user.displayName}`}
        </button>
      </nav>
      {error ? <p className="nav-error" role="alert">{error}</p> : null}
    </header>
  );
}
