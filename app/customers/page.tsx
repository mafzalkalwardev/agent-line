"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, type Customer } from "@/components/api";
import { useToast } from "@/components/ui/toast";

type Draft = Pick<Customer, "name" | "mobile" | "city" | "orderRef" | "notes">;
const blank: Draft = { name: "", mobile: "", city: "", orderRef: "", notes: "" };

export default function CustomersPage() {
  const { push: toast } = useToast();
  const params = useSearchParams();
  const editId = params?.get("edit") ?? null;
  const [query, setQuery] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [draft, setDraft] = useState<Draft>(blank);
  const [editing, setEditing] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const requestId = useRef(0);

  const load = useCallback(async (term: string) => {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const result = await api<{ customers: Customer[] }>(`/api/customers?q=${encodeURIComponent(term)}`);
      if (id === requestId.current) setCustomers(result.customers);
    } catch (reason) {
      if (id === requestId.current) setError(reason instanceof Error ? reason.message : "Customers could not be loaded.");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(query), query ? 220 : 0);
    return () => window.clearTimeout(timer);
  }, [load, query]);

  useEffect(() => {
    if (!editId) {
      setEditing(null);
      setDraft(blank);
      return;
    }
    let active = true;
    setError("");
    void api<{ customer: Customer }>(`/api/customers/${encodeURIComponent(editId)}`)
      .then(({ customer }) => {
        if (!active) return;
        setEditing(customer.id);
        setDraft({ name: customer.name, mobile: customer.mobile, city: customer.city, orderRef: customer.orderRef, notes: customer.notes });
      })
      .catch((reason: Error) => active && setError(reason.message));
    return () => { active = false; };
  }, [editId]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const result = await api<{ customer: Customer }>(editing ? `/api/customers/${editing}` : "/api/customers", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify(draft),
      });
      const savedMessage = editing ? "Customer record updated." : "Customer added to the CRM.";
      setMessage(savedMessage);
      toast(savedMessage);
      setEditing(null);
      setDraft(blank);
      await load(query);
      if (editId) window.history.replaceState(null, "", "/customers");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Customer could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  function cancelEdit() {
    setEditing(null);
    setDraft(blank);
    if (editId) window.history.replaceState(null, "", "/customers");
  }

  return (
    <main className="desk crm-page" style={{ gridTemplateColumns: "minmax(0, 1fr) minmax(280px, 340px)" }}>
      <section className="panel crm-list">
        <div className="section-head"><div><h1 className="display">Customer CRM</h1><p className="hint">Search customer records and open their calling history.</p></div><button type="button" onClick={() => void load(query)} disabled={loading}>Refresh</button></div>
        <label className="stack search-label">Search customers<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or phone number" /></label>
        {error ? <p className="error" role="alert">{error}</p> : null}
        <div className="crm-table-wrap">
          <table>
            <thead><tr><th>Customer</th><th>Mobile</th><th>City</th><th>Order ref</th><th>Actions</th></tr></thead>
            <tbody>
              {customers.map((customer) => <tr key={customer.id}>
                <td><strong>{customer.name}</strong>{customer.notes ? <small className="table-note">{customer.notes}</small> : null}</td>
                <td><a href={`tel:${customer.mobile}`}>{customer.mobile}</a></td><td>{customer.city || "—"}</td><td>{customer.orderRef || "—"}</td>
                <td><div className="table-actions"><Link className="button-link primary" href={`/?customer=${customer.id}`}>Call</Link><Link className="button-link" href={`/customers?edit=${customer.id}`}>Edit</Link><Link className="button-link" href={`/history?customer=${customer.id}`}>History</Link></div></td>
              </tr>)}
            </tbody>
          </table>
          {loading && customers.length === 0 ? <p className="empty-state">Loading customer records…</p> : null}
          {!loading && !error && customers.length === 0 ? <p className="empty-state">{query ? "No customers match that search." : "No customers yet. Add the first record using the form."}</p> : null}
        </div>
      </section>
      <aside className="panel customer-form">
        <h2 className="display">{editing ? "Edit customer" : "Add customer"}</h2>
        <p className="hint">Keep contact and order details together for the next call.</p>
        <form className="stack" onSubmit={(event) => void submit(event)}>
          <label className="stack">Customer name<input required autoComplete="name" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></label>
          <label className="stack">Mobile number<input required type="tel" autoComplete="tel" inputMode="tel" value={draft.mobile} onChange={(event) => setDraft({ ...draft, mobile: event.target.value })} placeholder="03xx xxxxxxx" /></label>
          <label className="stack">City<input autoComplete="address-level2" value={draft.city} onChange={(event) => setDraft({ ...draft, city: event.target.value })} /></label>
          <label className="stack">Order reference<input value={draft.orderRef} onChange={(event) => setDraft({ ...draft, orderRef: event.target.value })} /></label>
          <label className="stack">Notes<textarea value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} /></label>
          {error ? <p className="error" role="alert">{error}</p> : null}
          {message ? <p className="success" role="status">{message}</p> : null}
          <div className="row"><button className="primary" type="submit" disabled={saving}>{saving ? "Saving…" : editing ? "Save changes" : "Add customer"}</button>{editing ? <button type="button" onClick={cancelEdit} disabled={saving}>Cancel</button> : null}</div>
        </form>
      </aside>
    </main>
  );
}
