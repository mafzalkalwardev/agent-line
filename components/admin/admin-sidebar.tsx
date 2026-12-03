"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AdminUserMenu } from "./admin-user-menu";
import type { AgentUser } from "../api";

const links = [
  { href: "/admin/overview", label: "Overview" },
  { href: "/admin/agents", label: "Agents" },
  { href: "/admin/sim-lines", label: "SIM lines" },
  { href: "/admin/connection", label: "Connection" },
  { href: "/admin/reports", label: "Reports" },
  { href: "/admin/call-history", label: "Call history" },
  { href: "/admin/customers", label: "Customers" },
];

export function AdminSidebar({ user, onSignOut }: { user: AgentUser; onSignOut: () => void }) {
  const pathname = usePathname();
  return (
    <aside className="admin-sidebar panel" aria-label="Admin navigation">
      <p className="admin-sidebar-title display">Agent Line</p>
      <nav className="admin-sidebar-nav">
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className={pathname === link.href || (link.href !== "/admin/overview" && pathname?.startsWith(link.href)) ? "is-active" : ""}
            aria-current={pathname === link.href ? "page" : undefined}
          >
            {link.label}
          </Link>
        ))}
      </nav>
      <AdminUserMenu user={user} onSignOut={onSignOut} />
    </aside>
  );
}