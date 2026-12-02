"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, type Customer } from "@/components/api";

export default function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState({ name: "", mobile: "", city: "", orderRef: "", notes: "" });
  const [message, setMessage] = useState("");

  function load(next = query) {
    void api<{ customers: Customer[] }>(`/api/customers?q=${encodeURIComponent(next)}`).then((result) =>
      setCustomers(result.customers),
    );
  }

  useEffect(() => {
    load("");
  }, []);

  return (
    <main className="desk" style={{ gridTemplateColumns: "1fr" }}>
      <section className="panel stack">
        <h1 className="display">Customers</h1>
        <input
          placeholder="Search name or mobile"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            load(event.target.value);
          }}
        />
        <form
          className="stack"
          onSubmit={(event) => {
            event.preventDefault();
            setMessage("");
            api<{ customer: Customer }>("/api/customers", { method: "POST", body: JSON.stringify(form) })
              .then(() => {
                setForm({ name: "", mobile: "", city: "", orderRef: "", notes: "" });
                load();
              })
              .catch((error: Error) => setMessage(error.message));
          }}
        >
          <div className="row">
            <input placeholder="Name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required />
            <input placeholder="Mobile" value={form.mobile} onChange={(event) => setForm({ ...form, mobile: event.target.value })} required />
            <input placeholder="City" value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} />
            <input placeholder="Order reference" value={form.orderRef} onChange={(event) => setForm({ ...form, orderRef: event.target.value })} />
          </div>
          <textarea placeholder="Notes" value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} />
          <button className="primary" type="submit">Save customer</button>
        </form>
        {message ? <p className="error">{message}</p> : null}
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Mobile</th>
              <th>City</th>
              <th>Order</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {customers.map((customer) => (
              <tr key={customer.id}>
                <td>
                  <Link href={`/?customer=${customer.id}`}>{customer.name}</Link>
                </td>
                <td>{customer.mobile}</td>
                <td>{customer.city}</td>
                <td>{customer.orderRef}</td>
                <td>
                  <Link href={`/?customer=${customer.id}`}>Call</Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </main>
  );
}
