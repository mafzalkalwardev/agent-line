"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, type Customer } from "@/components/api";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/ui/page-header";
import { parseNumber } from "@/lib/numbers";

type Draft = Pick<Customer, "name" | "mobile" | "city" | "orderRef" | "notes">;
const blank: Draft = { name: "", mobile: "", city: "", orderRef: "", notes: "" };

export function CustomersView({
  title,
  historyBasePath,
  adminSurface,
}: {
  title: string;
  historyBasePath: string;
  adminSurface: boolean;
}) {
  const { push: toast } = useToast();
  const params = useSearchParams();
  const editId = params?.get("edit") ?? null;
  const prefillMobile = params?.get("mobile") ?? null;
  const [query, setQuery] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [draft, setDraft] = useState<Draft>(blank);
  const [editing, setEditing] = useState<number | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fieldError, setFieldError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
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
    if (editId) {
      let active = true;
      void api<{ customer: Customer }>(`/api/customers/${encodeURIComponent(editId)}`)
        .then(({ customer }) => {
          if (!active) return;
          setEditing(customer.id);
          setDraft({ name: customer.name, mobile: customer.mobile, city: customer.city, orderRef: customer.orderRef, notes: customer.notes });
          setDrawerOpen(true);
        })
        .catch((reason: Error) => active && setError(reason.message));
      return () => { active = false; };
    }
    if (prefillMobile) {
      setDraft({ ...blank, mobile: decodeURIComponent(prefillMobile) });
      setDrawerOpen(true);
    }
  }, [editId, prefillMobile]);

  function validateMobile(raw: string): string | null {
    const parsed = parseNumber(raw);
    if (parsed.kind === "invalid") return "Enter a Pakistani mobile (03xx…) or +92…";
    return null;
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setFieldError("");
    const mobileError = validateMobile(draft.mobile);
    if (mobileError) {
      setFieldError(mobileError);
      return;
    }
    const parsed = parseNumber(draft.mobile);
    const mobile = parsed.kind !== "invalid" ? parsed.stored : draft.mobile;
    setSaving(true);
    setError("");
    try {
      await api<{ customer: Customer }>(editing ? `/api/customers/${editing}` : "/api/customers", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify({ ...draft, mobile }),
      });
      toast(editing ? "Customer updated." : "Customer added.");
      setDrawerOpen(false);
      setEditing(null);
      setDraft(blank);
      const base = adminSurface ? "/admin/customers" : "/customers";
      window.history.replaceState(null, "", base);
      await load(query);
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : "Customer could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  function openAdd() {
    setEditing(null);
    setDraft(blank);
    setFieldError("");
    setDrawerOpen(true);
  }

  const customersBase = adminSurface ? "/admin/customers" : "/customers";

  return (
    <div className="admin-page stack customers-page">
      <PageHeader
        title={title}
        description="Search records and keep contact details ready for the desk."
        actions={
          <button type="button" className="primary" onClick={openAdd}>
            Add
          </button>
        }
      />
      <label className="stack search-label">Search<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or phone" /></label>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <div className="panel table-wrap">
        <table className="admin-table customers-table">
          <thead><tr><th>Customer</th><th>Mobile</th><th>City</th><th>Order ref</th><th>Actions</th></tr></thead>
          <tbody>
            {customers.map((customer) => (
              <tr key={customer.id}>
                <td className="text-nowrap"><strong>{customer.name}</strong></td>
                <td className="text-nowrap">{customer.mobile}</td>
                <td>{customer.city || "—"}</td>
                <td>{customer.orderRef || "—"}</td>
                <td>
                  <div className="row table-actions">
                    {!adminSurface ? <Link href={`/?customer=${customer.id}`}>Call</Link> : null}
                    <Link href={`${customersBase}?edit=${customer.id}`}>Edit</Link>
                    <Link href={`${historyBasePath}?customer=${customer.id}`}>History</Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && customers.length === 0 ? <p className="empty-state">Loading…</p> : null}
        {!loading && !error && customers.length === 0 ? (
          <div className="empty-state stack">
            <p>{query ? "No customers match that search." : "No customers yet."}</p>
            <button type="button" className="btn-quiet" onClick={openAdd}>
              Add
            </button>
          </div>
        ) : null}
      </div>

      {drawerOpen ? (
        <div className="drawer-backdrop" role="presentation" onClick={() => setDrawerOpen(false)}>
          <aside className="drawer panel stack" onClick={(e) => e.stopPropagation()}>
            <h2 className="display">{editing ? "Edit customer" : "Add customer"}</h2>
            <form className="stack" onSubmit={(e) => void submit(e)}>
              <label className="stack">Customer name<span className="required-mark">Required</span><input required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
              <label className="stack">Mobile<span className="required-mark">Required</span><input required type="tel" value={draft.mobile} onChange={(e) => setDraft({ ...draft, mobile: e.target.value })} placeholder="03xx or +92…" /></label>
              <label className="stack">City<input value={draft.city} onChange={(e) => setDraft({ ...draft, city: e.target.value })} /></label>
              <label className="stack">Order reference<input value={draft.orderRef} onChange={(e) => setDraft({ ...draft, orderRef: e.target.value })} /></label>
              <label className="stack">Notes<textarea value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} /></label>
              {fieldError ? <p className="error" role="alert">{fieldError}</p> : null}
              {error ? <p className="error" role="alert">{error}</p> : null}
              <div className="row">
                <button className="primary" type="submit" disabled={saving}>{saving ? "Saving…" : editing ? "Save" : "Add customer"}</button>
                <button type="button" onClick={() => setDrawerOpen(false)}>Cancel</button>
              </div>
            </form>
          </aside>
        </div>
      ) : null}
    </div>
  );
}