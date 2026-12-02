"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { api, type AgentUser } from "./api";

const links = [
  { href: "/", label: "Calls" },
  { href: "/customers", label: "Customers" },
  { href: "/history", label: "History" },
];

export function Nav({ user, onSignOut }: { user: AgentUser; onSignOut: () => void }) {
  const pathname = usePathname();
  return (
    <header className="topbar">
      <div>
        <p className="display wordmark">
          Agent Line
          <span>Order desk</span>
        </p>
      </div>
      <nav>
        {links.map((link) => (
          <Link key={link.href} href={link.href} aria-current={pathname === link.href ? "page" : undefined}>
            {link.label}
          </Link>
        ))}
        {user.role === "admin" ? (
          <Link href="/admin" aria-current={pathname === "/admin" ? "page" : undefined}>
            Reports
          </Link>
        ) : null}
        <button
          className="text-button"
          type="button"
          onClick={() => {
            void api("/api/logout", { method: "POST" }).finally(onSignOut);
          }}
        >
          Sign out {user.displayName}
        </button>
      </nav>
    </header>
  );
}
