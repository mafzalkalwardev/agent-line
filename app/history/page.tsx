"use client";

import { useEffect, useState } from "react";
import { api, type CallRecord } from "@/components/api";
import { useAgent } from "@/components/providers";
import { formatTalk, talkSeconds } from "@/lib/stats";

export default function HistoryPage() {
  const me = useAgent();
  const [calls, setCalls] = useState<CallRecord[]>([]);

  useEffect(() => {
    void api<{ calls: CallRecord[] }>("/api/calls").then((result) => setCalls(result.calls));
  }, []);

  return (
    <main className="desk" style={{ gridTemplateColumns: "1fr" }}>
      <section className="panel">
        <h1 className="display">{me.role === "admin" ? "Every agent" : "Your calls"}</h1>
        <p className="hint">{me.role === "admin" ? "Every call, with who made it and which number was used." : "Only the calls you made or answered."}</p>
        <table>
          <thead>
            <tr>
              <th>Started</th>
              <th>Ended</th>
              <th>Talk time</th>
              <th>Agent</th>
              <th>Customer</th>
              <th>Type</th>
              <th>Line</th>
              <th>Result</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {calls.map((call) => (
              <tr key={call.id}>
                <td>{new Date(call.startedAt).toLocaleString()}</td>
                <td>{call.endedAt ? new Date(call.endedAt).toLocaleString() : "Still open"}</td>
                <td>{formatTalk(talkSeconds(call.startedAt, call.endedAt, new Date()))}</td>
                <td>{call.agent?.displayName || "—"}</td>
                <td>{call.customer?.name || call.remoteNumber}</td>
                <td>{call.direction === "inbound" ? "Incoming" : "Outgoing"}</td>
                <td>{call.simNumber || "—"}</td>
                <td>{call.disposition === "no_answer" ? "No answer" : call.disposition === "order_confirmed" ? "Order confirmed" : call.disposition === "callback" ? "Call back" : call.disposition === "answered" ? "Answered" : "Still open"}</td>
                <td>{call.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
