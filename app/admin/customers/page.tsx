"use client";

import { CustomersView } from "@/components/customers/customers-view";

export default function AdminCustomersPage() {
  return <CustomersView title="Customers" historyBasePath="/admin/call-history" adminSurface />;
}