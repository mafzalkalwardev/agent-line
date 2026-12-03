"use client";

import { useSearchParams } from "next/navigation";
import { CallHistoryView } from "@/components/calls/call-history-view";
import { useAgent } from "@/components/providers";
import Link from "next/link";

export default function HistoryPage() {
  const me = useAgent();
  const params = useSearchParams();
  const customerId = params?.get("customer") ?? null;
  if (me.role === "admin") {
    return (
      <main className="desk admin-desk">
        <section className="panel stack">
          <p className="hint">Admins use the full call history in admin.</p>
          <Link className="primary button-link" href="/admin/call-history">Open admin call history</Link>
        </section>
      </main>
    );
  }
  return (
    <CallHistoryView
      adminScope={false}
      customerId={customerId}
      title="Your call history"
      description="Your calls only."
    />
  );
}