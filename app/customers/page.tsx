"use client";

import { CustomersView } from "@/components/customers/customers-view";
import { useAgent } from "@/components/providers";
import Link from "next/link";

export default function CustomersPage() {
  const me = useAgent();
  if (me.role === "admin") {
    return (
      <main className="desk admin-desk">
        <section className="panel stack">
          <p className="hint">Admins manage customers under admin.</p>
          <Link className="primary button-link" href="/admin/customers">Open admin customers</Link>
        </section>
      </main>
    );
  }
  return <CustomersView title="Customers" historyBasePath="/history" adminSurface={false} />;
}