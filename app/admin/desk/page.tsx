"use client";

import { DeskReportPage } from "@/components/admin/desk-report-page";
import { PageHeader } from "@/components/ui/page-header";

export default function DeskTimePage() {
  return (
    <div className="admin-page stack">
      <PageHeader
        title="Desk time"
        description="Who is signed in, how long they were active or idle, and the calls on that time."
      />
      <DeskReportPage />
    </div>
  );
}
