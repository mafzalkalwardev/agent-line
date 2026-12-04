"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { AgentUser } from "./api";
import { AgentUserMenu } from "./agent-user-menu";
import { DeskTimer } from "./desk-timer";

const links = [
  { href: "/", label: "Calls" },
  { href: "/customers", label: "Customers" },
  { href: "/history", label: "History" },
];

export function AgentNav({ user, onSignOut }: { user: AgentUser; onSignOut: () => void }) {
  const pathname = usePathname();
  return (
    <header className="topbar agent-topbar">
      <p className="display agent-tabs-title">Agent Line</p>
      <nav className="topbar-nav agent-tabs" aria-label="Main">
        {links.map((link) => (
          <Link key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined}>
            {link.label}
          </Link>
        ))}
      </nav>
      {user.role === "agent" ? <DeskTimer simSlot={user.simSlot ?? null} /> : null}
      <AgentUserMenu user={user} onSignOut={onSignOut} />
    </header>
  );
}