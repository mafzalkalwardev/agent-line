"use client";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { ReportsCharts } from "@/components/admin/reports-charts";

export default function ReportsPage() {
  return (
    <div className="admin-page stack">
      <AdminPageHeader title="Reports" description="Today’s call volume and talk time." />
      <section className="panel">
        <ReportsCharts />
      </section>
    </div>
  );
}