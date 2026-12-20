import { useEffect, useMemo, useState } from "react";
import { supabase } from "../lib/supabase";
import { date, errorText, money } from "../lib/format";
import { useParam } from "../lib/router";
import type { PageKey, Profile } from "../types";
import { DataTable, PageHeader, Segmented, Status, Toolbar, useRows, useUi } from "../components/ui";

export function CustomersPage({ me, navigate }: { me: string; navigate: (p: PageKey, params?: Record<string, string>) => void }) {
  const { toast, confirm } = useUi();
  const [q, setQ] = useParam("q");
  const [role, setRole] = useParam("role", "all");
  const [spend, setSpend] = useState<Record<string, { orders: number; total: number }>>({});
  const { rows, setRows, loading, error, reload } = useRows<Profile>(() => supabase.from("profiles").select("*").order("created_at", { ascending: false }));

  useEffect(() => {
    supabase.from("orders").select("user_id, amount, status").neq("status", "cancelled").then(({ data }) => {
      const s: Record<string, { orders: number; total: number }> = {};
      (data ?? []).forEach((o) => { s[o.user_id] ??= { orders: 0, total: 0 }; s[o.user_id].orders++; s[o.user_id].total += Number(o.amount); });
      setSpend(s);
    });
  }, []);

  const filtered = useMemo(() => rows.filter((p) =>
    (role === "all" || p.role === role) && (!q || `${p.full_name ?? ""} ${p.email ?? ""} ${p.phone ?? ""}`.toLowerCase().includes(q.toLowerCase())),
  ), [rows, q, role]);

  const toggleRole = async (p: Profile) => {
    const next = p.role === "admin" ? "customer" : "admin";
    const ok = await confirm({
      title: next === "admin" ? `Give ${p.full_name ?? "this user"} admin access?` : `Remove admin access from ${p.full_name ?? "this user"}?`,
      body: next === "admin" ? "They will be able to change products, prices, orders and other admins." : undefined,
      confirm: next === "admin" ? "Make admin" : "Remove access", danger: true,
    });
    if (!ok) return;
    const { error: err } = await supabase.from("profiles").update({ role: next }).eq("id", p.id);
    if (err) return toast(errorText(err), { tone: "error" });
    setRows((list) => list.map((x) => (x.id === p.id ? { ...x, role: next } : x)));
    toast(next === "admin" ? "Admin access granted" : "Admin access removed");
  };

  return (
    <div className="page">
      <PageHeader eyebrow="People" title="Customers" subtitle="Everyone with a storefront or admin account." />
      <section className="panel">
        <Toolbar search={q} onSearch={setQ} placeholder="Name, email or phone…">
          <Segmented label="Role" value={role} onChange={setRole} options={[
            { value: "all", label: "Everyone", count: rows.length },
            { value: "customer", label: "Customers", count: rows.filter((r) => r.role === "customer").length },
            { value: "admin", label: "Admins", count: rows.filter((r) => r.role === "admin").length },
          ]} />
        </Toolbar>
        <DataTable headers={["Person", "Orders", "Spent", "Role", "Joined", ""]} loading={loading} error={error} onRetry={reload} empty={filtered.length === 0}>
          {filtered.map((p) => (
            <tr key={p.id}>
              <td>
                <div className="product-cell">
                  <span className="avatar">{(p.full_name ?? p.email ?? "?")[0].toUpperCase()}</span>
                  <div><strong>{p.full_name ?? "—"}</strong><small>{p.email}{p.phone ? ` · ${p.phone}` : ""}</small></div>
                </div>
              </td>
              <td>{spend[p.id]?.orders ? <button className="link-btn" onClick={() => navigate("orders", { q: p.email ?? "" })}>{spend[p.id].orders}</button> : 0}</td>
              <td>{money(spend[p.id]?.total ?? 0)}</td>
              <td><Status value={p.role} /></td>
              <td>{date(p.created_at)}</td>
              <td className="row-actions">
                {p.id !== me && <button className="btn ghost sm" onClick={() => toggleRole(p)}>{p.role === "admin" ? "Remove admin" : "Make admin"}</button>}
              </td>
            </tr>
          ))}
        </DataTable>
      </section>
    </div>
  );
}
