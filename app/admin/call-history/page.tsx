"use client";

import { useSearchParams } from "next/navigation";
import { CallHistoryView } from "@/components/calls/call-history-view";

export default function AdminCallHistoryPage() {
  const params = useSearchParams();
  const customerId = params?.get("customer") ?? null;
  return (
    <CallHistoryView
      adminScope
      customerId={customerId}
      title="Call history"
      description="All agents."
    />
  );
}