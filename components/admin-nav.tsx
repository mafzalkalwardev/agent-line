"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { api, type AgentUser } from "./api";
import { ThemeToggle } from "./theme-toggle";

const links = [
  { href: "/admin", label: "Overview" },
  { href: "/admin#agents", label: "Agents" },
  { href: "/admin#lines", label: "SIM lines" },
  { href: "/admin#trunk", label: "Connection" },
  { href: "/admin#reports", label: "Reports" },
  { href: "/history", label: "Call history" },
  { href: "/customers", label: "Customers" },
];

export function AdminNav({ user, onSignOut }: { user: AgentUser; onSignOut: () => void }) {
  const pathname = usePathname();
  const [signingOut, setSigningOut] = useState(false);
  return (
    <header className="topbar admin-topbar">
      <div className="admin-brand">
        <p className="display wordmark">
          Agent Line
          <span>Administration</span>
        </p>
      </div>
      <nav className="admin-sidebar-nav topbar-nav" aria-label="Admin">
        {links.map((link) => (
          <Link key={link.href} href={link.href} aria-current={pathname === "/admin" && link.href === "/admin" ? "page" : undefined}>
            {link.label}
          </Link>
        ))}
        <ThemeToggle />
        <button
          className="text-button"
          type="button"
          disabled={signingOut}
          onClick={async () => {
            setSigningOut(true);
            try {
              await api("/api/logout", { method: "POST" });
              onSignOut();
            } catch {
              setSigningOut(false);
            }
          }}
        >
          Sign out · {user.displayName}
        </button>
      </nav>
    </header>
  );
}