"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { PageHeader } from "../ui/page-header";

type AuditEntry = {
  id: number;
  createdAt: string;
  actorUsername: string;
  action: string;
  subjectType: string;
  subjectId: string;
  detail: string;
};

export function AuditPage() {
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api<{ entries: AuditEntry[] }>("/api/admin/audit");
      setEntries(result.entries);
      setError("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The audit log could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="admin-page stack">
      <PageHeader
        title="Audit"
        description="Who created, deleted, re-invited, or reassigned a gateway line or desk user. Passwords and invite tokens are not stored here."
      />
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="panel table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>When</th>
              <th>Who</th>
              <th>What</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => (
              <tr key={entry.id}>
                <td className="text-nowrap">{new Date(entry.createdAt).toLocaleString()}</td>
                <td className="text-nowrap">{entry.actorUsername}</td>
                <td>{entry.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!loading && entries.length === 0 ? <p className="empty-state">No line or user changes have been recorded yet.</p> : null}
      </div>
    </div>
  );
}
