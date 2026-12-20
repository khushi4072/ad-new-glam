import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowUpRight, CircleDollarSign, Clock, Package, ShoppingBag, Users } from "lucide-react";
import { supabase } from "../lib/supabase";
import { date, imgUrl, money } from "../lib/format";
import type { Order, PageKey, Product } from "../types";
import { PageHeader, Status } from "../components/ui";

type Stats = { revenue: number; orders: number; pending: number; products: number; customers: number };
type Recent = Pick<Order, "id" | "number" | "amount" | "status" | "created_at"> & { profiles: { full_name: string | null } | null };

export function Dashboard({ navigate, name }: { navigate: (p: PageKey, params?: Record<string, string>) => void; name: string }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [paid, setPaid] = useState<{ amount: number; created_at: string }[]>([]);
  const [lowStock, setLowStock] = useState<Pick<Product, "id" | "name" | "stock" | "image">[]>([]);

  useEffect(() => {
    const since = new Date(Date.now() - 13 * 864e5);
    since.setHours(0, 0, 0, 0);
    (async () => {
      const [orders, pending, products, customers, payments, recentRes, low] = await Promise.all([
        supabase.from("orders").select("id", { count: "exact", head: true }),
        supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending"),
        supabase.from("products").select("id", { count: "exact", head: true }),
        supabase.from("profiles").select("id", { count: "exact", head: true }).eq("role", "customer"),
        supabase.from("payments").select("amount,created_at").eq("status", "succeeded"),
        supabase.from("orders").select("id,number,amount,status,created_at,profiles(full_name)").order("created_at", { ascending: false }).limit(6),
        supabase.from("products").select("id,name,stock,image").lte("stock", 5).order("stock").limit(5),
      ]);
      const all = (payments.data ?? []) as { amount: number; created_at: string }[];
      setStats({
        revenue: all.reduce((s, p) => s + Number(p.amount), 0),
        orders: orders.count ?? 0,
        pending: pending.count ?? 0,
        products: products.count ?? 0,
        customers: customers.count ?? 0,
      });
      setPaid(all.filter((p) => new Date(p.created_at) >= since));
      setRecent((recentRes.data ?? []) as unknown as Recent[]);
      setLowStock(low.data ?? []);
    })();
  }, []);

  // revenue per day for the last 14 days
  const days = useMemo(() => Array.from({ length: 14 }, (_, i) => {
    const d = new Date(Date.now() - (13 - i) * 864e5);
    const key = d.toDateString();
    return { label: d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }), total: paid.filter((p) => new Date(p.created_at).toDateString() === key).reduce((s, p) => s + Number(p.amount), 0) };
  }), [paid]);
  const peak = Math.max(...days.map((d) => d.total), 1);
  const fortnight = days.reduce((s, d) => s + d.total, 0);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";

  const cards = [
    { label: "Revenue (paid)", value: stats && money(stats.revenue), icon: CircleDollarSign, go: "payments" as PageKey },
    { label: "Orders", value: stats?.orders, icon: ShoppingBag, go: "orders" as PageKey },
    { label: "Awaiting action", value: stats?.pending, icon: Clock, go: "orders" as PageKey, params: { status: "pending" } },
    { label: "Products", value: stats?.products, icon: Package, go: "products" as PageKey },
    { label: "Customers", value: stats?.customers, icon: Users, go: "customers" as PageKey },
  ];

  return (
    <div className="page">
      <PageHeader eyebrow="Overview" title={`${greeting}, ${name.split(" ")[0]}`} subtitle="Here's how the store is doing." />

      <div className="stats">
        {cards.map((c, i) => (
          <button key={c.label} className="stat reveal" style={{ "--d": i } as React.CSSProperties} onClick={() => navigate(c.go, c.params)}>
            <span className="stat-icon"><c.icon size={18} /></span>
            <span className="stat-label">{c.label}</span>
            <strong>{c.value ?? <span className="skeleton w-60" />}</strong>
            <ArrowUpRight size={15} className="stat-go" />
          </button>
        ))}
      </div>

      <div className="dash-grid">
        <section className="panel reveal">
          <header className="panel-head">
            <div><h2>Revenue, last 14 days</h2><p>{money(fortnight)} from successful payments</p></div>
          </header>
          <div className="bars" role="img" aria-label={`Daily revenue for the last 14 days, peak ${money(peak)}`}>
            {days.map((d) => (
              <div key={d.label} className="bar" title={`${d.label}: ${money(d.total)}`}>
                <span style={{ "--h": d.total / peak } as React.CSSProperties} />
                <small>{d.label.split(" ")[0]}</small>
              </div>
            ))}
          </div>
        </section>

        <section className="panel reveal">
          <header className="panel-head"><div><h2>Low stock</h2><p>5 units or fewer</p></div></header>
          {lowStock.length === 0 ? <div className="empty compact"><span>Everything is well stocked.</span></div> : (
            <ul className="mini-list">
              {lowStock.map((p) => (
                <li key={p.id}>
                  <button onClick={() => navigate("products", { edit: p.id })}>
                    {p.image ? <img src={imgUrl(p.image, 80)} alt="" /> : <span className="thumb-blank" />}
                    <span>{p.name}</span>
                    <span className={p.stock === 0 ? "stock-pill out" : "stock-pill"}><AlertTriangle size={12} />{p.stock === 0 ? "Sold out" : `${p.stock} left`}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="panel reveal">
        <header className="panel-head">
          <div><h2>Recent orders</h2><p>Latest activity from the storefront</p></div>
          <button className="btn ghost sm" onClick={() => navigate("orders")}>View all</button>
        </header>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Status</th><th>Placed</th></tr></thead>
            <tbody>
              {recent.map((o) => (
                <tr key={o.id} className="clickable" onClick={() => navigate("orders", { open: o.id })}>
                  <td><strong>#{o.number}</strong></td>
                  <td>{o.profiles?.full_name ?? "Customer"}</td>
                  <td>{money(o.amount)}</td>
                  <td><Status value={o.status} /></td>
                  <td>{date(o.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {stats && recent.length === 0 && <div className="empty"><strong>No orders yet</strong><span>Orders placed on the storefront will show up here.</span></div>}
        </div>
      </section>
    </div>
  );
}
