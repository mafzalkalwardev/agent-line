"use client";

import { Suspense } from "react";
import { SetupGuidePage } from "@/components/admin/setup-guide-page";

export default function Page() {
  return (
    <Suspense fallback={<div className="admin-page">Loading setup guide…</div>}>
      <SetupGuidePage />
    </Suspense>
  );
}