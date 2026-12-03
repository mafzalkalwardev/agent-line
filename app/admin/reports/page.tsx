"use client";

import { PageHeader } from "@/components/ui/page-header";
import { ReportsCharts } from "@/components/admin/reports-charts";

export default function ReportsPage() {
  return (
    <div className="admin-page stack">
      <PageHeader title="Reports" description="Today’s call volume and talk time." />
      <section className="panel">
        <ReportsCharts />
      </section>
    </div>
  );
}