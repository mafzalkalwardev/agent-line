"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import type { AgentUser } from "./api";
import { AgentNav } from "./agent-nav";

export function AppShell({
  user,
  onSignOut,
  children,
}: {
  user: AgentUser;
  onSignOut: () => void;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const adminSurface = pathname?.startsWith("/admin") ?? false;
  return (
    <div className={`shell ${adminSurface ? "shell-admin" : "shell-agent"}`}>
      {!adminSurface ? <AgentNav user={user} onSignOut={onSignOut} /> : null}
      {children}
    </div>
  );
}