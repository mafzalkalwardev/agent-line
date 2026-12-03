"use client";

import type { ReactNode } from "react";
import { useAgent, useSignOut } from "../providers";
import { AdminGuard } from "./admin-guard";
import { AdminSidebar } from "./admin-sidebar";

export function AdminShell({ children }: { children: ReactNode }) {
  const me = useAgent();
  const signOut = useSignOut();
  return (
    <AdminGuard>
      {me.role === "admin" ? (
        <div className="admin-layout">
          <AdminSidebar user={me} onSignOut={signOut} />
          <div className="admin-main">{children}</div>
        </div>
      ) : null}
    </AdminGuard>
  );
}