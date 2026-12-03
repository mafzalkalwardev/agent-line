"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useAgent } from "../providers";

export function AdminGuard({ children }: { children: ReactNode }) {
  const me = useAgent();
  if (me.role !== "admin") {
    return (
      <main className="admin-main admin-denied">
        <section className="panel stack">
          <h1 className="display">Admin access required</h1>
          <p>This area is for shop administrators. Your account is signed in as an agent.</p>
          <Link className="primary button-link" href="/">
            Return to call desk
          </Link>
        </section>
      </main>
    );
  }
  return children;
}