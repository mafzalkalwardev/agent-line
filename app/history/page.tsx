"use client";

import { useEffect, useState } from "react";
import { api, type CallRecord } from "@/components/api";

export default function HistoryPage() {
  const [calls, setCalls] = useState<CallRecord[]>([]);

  useEffect(() => {
    void api<{ calls: CallRecord[] }>("/api/calls").then((result) => setCalls(result.calls));
  }, []);

  return (
    <main className="desk" style={{ gridTemplateColumns: "1fr" }}>
      <section className="panel">
        <h1 className="display">Call history</h1>
        <table>
          <thead>
            <tr>
              <th>When</th>
              <th>Agent</th>
              <th>Customer</th>
              <th>Direction</th>
              <th>SIM</th>
              <th>Disposition</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {calls.map((call) => (
              <tr key={call.id}>
                <td>
                  {call.startedAt}
                  {call.endedAt ? ` – ${call.endedAt}` : ""}
                </td>
                <td>{call.agent?.displayName || "—"}</td>
                <td>{call.customer?.name || call.remoteNumber}</td>
                <td>{call.direction}</td>
                <td>{call.simNumber || "—"}</td>
                <td>{call.disposition || "—"}</td>
                <td>{call.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
