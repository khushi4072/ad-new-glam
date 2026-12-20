import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  BarChart3,
  Boxes,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  CreditCard,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Users,
  X,
} from "lucide-react";
import { supabase } from "./lib/supabase";
import type { Category, Coupon, Order, Page, Payment, Product, Profile } from "./types";

const navItems: { label: Page; icon: typeof LayoutDashboard }[] = [
  { label: "Dashboard", icon: LayoutDashboard },
  { label: "Products", icon: Package },
  { label: "Categories", icon: Boxes },
  { label: "Coupons", icon: Tag },
  { label: "Orders", icon: ShoppingBag },
  { label: "Payments", icon: CreditCard },
  { label: "Users", icon: Users },
];

const money = (value: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(value);

const slugify = (value: string) =>
  value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

function AuthScreen({ onAuthenticated }: { onAuthenticated: (profile: Profile) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (mode === "signup") {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: name } },
        });
        if (signUpError) throw signUpError;
        if (!data.user) throw new Error("Account created. Please check your email to verify it.");
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) throw signInError;
      }
      const { data: sessionData } = await supabase.auth.getSession();
      const user = sessionData.session?.user;
      if (!user) {
        setMode("login");
        setError("Check your email for a verification link, then sign in.");
        return;
      }
      const { data: profile, error: profileError } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", user.id)
        .single();
      if (profileError) throw profileError;
      if (profile.role !== "admin") throw new Error("This account does not have admin access.");
      onAuthenticated(profile);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <section className="auth-brand">
        <div className="brand-mark"><ShieldCheck size={30} /></div>
        <div>
          <p>PORTAL ADMIN</p>
          <h1>Manage your store with clarity.</h1>
          <span>Products, categories, coupons, orders and payments in one secure workspace.</span>
        </div>
      </section>
      <section className="auth-card">
        <div className="auth-heading">
          <h2>{mode === "login" ? "Welcome back" : "Create admin account"}</h2>
          <p>{mode === "login" ? "Sign in to open your control center." : "New accounts start as customers and require admin approval."}</p>
        </div>
        <form onSubmit={submit}>
          {mode === "signup" && (
            <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>
          )}
          <label>Email address<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
          <label>Password<input type="password" value={password} minLength={6} onChange={(e) => setPassword(e.target.value)} required /></label>
          {error && <div className="form-error">{error}</div>}
          <button className="primary-btn auth-submit" disabled={busy}>
            {busy ? "Please wait..." : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>
        <button className="text-btn" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setError(""); }}>
          {mode === "login" ? "Need an account? Sign up" : "Already registered? Sign in"}
        </button>
      </section>
    </main>
  );
}

function StatCard({ title, value, icon: Icon, tone }: { title: string; value: string; icon: typeof BarChart3; tone: string }) {
  return (
    <article className="stat-card">
      <div className={`stat-icon ${tone}`}><Icon size={21} /></div>
      <div><span>{title}</span><strong>{value}</strong></div>
    </article>
  );
}

function Dashboard({ refreshKey }: { refreshKey: number }) {
  const [stats, setStats] = useState({ products: 0, orders: 0, users: 0, earnings: 0 });
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      setLoading(true);
      const [products, ordersResult, users, payments] = await Promise.all([
        supabase.from("products").select("*", { count: "exact", head: true }),
        supabase.from("orders").select("*").order("created_at", { ascending: false }).limit(5),
        supabase.from("profiles").select("*", { count: "exact", head: true }),
        supabase.from("payments").select("amount").eq("status", "succeeded"),
      ]);
      setStats({
        products: products.count ?? 0,
        orders: ordersResult.data?.length ?? 0,
        users: users.count ?? 0,
        earnings: (payments.data ?? []).reduce((sum, item) => sum + Number(item.amount), 0),
      });
      setOrders(ordersResult.data ?? []);
      setLoading(false);
    })();
  }, [refreshKey]);

  return (
    <div className="page">
      <header className="page-head"><div><h1>Dashboard</h1><p>Here is what is happening with your store today.</p></div></header>
      <div className="stats-grid">
        <StatCard title="Total earnings" value={money(stats.earnings)} icon={CircleDollarSign} tone="green" />
        <StatCard title="Total orders" value={String(stats.orders)} icon={ShoppingBag} tone="purple" />
        <StatCard title="Products" value={String(stats.products)} icon={Package} tone="orange" />
        <StatCard title="Customers" value={String(stats.users)} icon={Users} tone="blue" />
      </div>
      <section className="panel">
        <div className="panel-head"><div><h2>Recent orders</h2><p>Latest customer activity</p></div></div>
        {loading ? <div className="empty-state">Loading...</div> : (
          <div className="table-wrap"><table><thead><tr><th>Order</th><th>Amount</th><th>Payment</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>{orders.map((order) => <tr key={order.id}>
              <td><strong>#{order.id.slice(0, 8)}</strong></td><td>{money(order.amount)}</td>
              <td>{order.payment_method ?? "Not set"}</td><td><span className={`status ${order.status}`}>{order.status}</span></td>
              <td>{new Date(order.created_at).toLocaleDateString("en-IN")}</td>
            </tr>)}</tbody></table></div>
        )}
        {!loading && orders.length === 0 && <div className="empty-state">No orders yet.</div>}
      </section>
    </div>
  );
}

function ProductsPage({ refresh }: { refresh: () => void }) {
  const [rows, setRows] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", price: "", compare_at_price: "", stock: "0", category_id: "", status: "active", featured: false, description: "", image_url: "" });

  const load = async () => {
    const [products, cats] = await Promise.all([
      supabase.from("products").select("*").order("created_at", { ascending: false }),
      supabase.from("categories").select("*").order("name"),
    ]);
    setRows(products.data ?? []);
    setCategories(cats.data ?? []);
  };
  useEffect(() => { load(); }, []);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    const { error } = await supabase.from("products").insert({
      name: form.name,
      slug: slugify(form.name),
      price: Number(form.price),
      compare_at_price: form.compare_at_price ? Number(form.compare_at_price) : null,
      stock: Number(form.stock),
      category_id: form.category_id || null,
      status: form.status,
      featured: form.featured,
      description: form.description || null,
      image_url: form.image_url || null,
    });
    if (error) return alert(error.message);
    setOpen(false);
    setForm({ name: "", price: "", compare_at_price: "", stock: "0", category_id: "", status: "active", featured: false, description: "", image_url: "" });
    load();
    refresh();
  };

  return (
    <div className="page">
      <PageHeader title="Products" subtitle="Create and manage your store inventory." action="Add product" onAdd={() => setOpen(true)} />
      <DataTable headers={["Product", "Category", "Price", "Stock", "Status"]}>
        {rows.map((row) => <tr key={row.id}><td><strong>{row.name}</strong><small>{row.slug}</small></td>
          <td>{categories.find((c) => c.id === row.category_id)?.name ?? "Uncategorized"}</td><td>{money(row.price)}</td>
          <td>{row.stock}</td><td><span className={`status ${row.status}`}>{row.status}</span></td></tr>)}
      </DataTable>
      {open && <Modal title="Add product" close={() => setOpen(false)}>
        <form className="modal-form" onSubmit={save}>
          <label>Product name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></label>
          <div className="form-grid"><label>Price<input type="number" min="0" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} required /></label>
            <label>Compare price<input type="number" min="0" step="0.01" value={form.compare_at_price} onChange={(e) => setForm({ ...form, compare_at_price: e.target.value })} /></label></div>
          <div className="form-grid"><label>Stock<input type="number" min="0" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} required /></label>
            <label>Category<select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}><option value="">Uncategorized</option>{categories.map((c) => <option value={c.id} key={c.id}>{c.name}</option>)}</select></label></div>
          <label>Image URL<input type="url" value={form.image_url} onChange={(e) => setForm({ ...form, image_url: e.target.value })} /></label>
          <label>Description<textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <div className="form-grid"><label>Status<select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="active">Active</option><option value="draft">Draft</option></select></label>
            <label className="check-label"><input type="checkbox" checked={form.featured} onChange={(e) => setForm({ ...form, featured: e.target.checked })} /> Featured product</label></div>
          <button className="primary-btn">Save product</button>
        </form>
      </Modal>}
    </div>
  );
}

function CategoriesPage() {
  const [rows, setRows] = useState<Category[]>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const load = async () => setRows((await supabase.from("categories").select("*").order("name")).data ?? []);
  useEffect(() => { load(); }, []);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const { error } = await supabase.from("categories").insert({ name, slug: slugify(name), description: description || null });
    if (error) return alert(error.message);
    setOpen(false); setName(""); setDescription(""); load();
  };
  return <div className="page"><PageHeader title="Categories" subtitle="Organize products into clear collections." action="Add category" onAdd={() => setOpen(true)} />
    <DataTable headers={["Name", "Slug", "Description", "Created"]}>{rows.map((row) => <tr key={row.id}><td><strong>{row.name}</strong></td><td>{row.slug}</td><td>{row.description ?? "-"}</td><td>{new Date(row.created_at).toLocaleDateString("en-IN")}</td></tr>)}</DataTable>
    {open && <Modal title="Add category" close={() => setOpen(false)}><form className="modal-form" onSubmit={save}><label>Name<input value={name} onChange={(e) => setName(e.target.value)} required /></label><label>Description<textarea value={description} onChange={(e) => setDescription(e.target.value)} /></label><button className="primary-btn">Save category</button></form></Modal>}
  </div>;
}

function CouponsPage() {
  const [rows, setRows] = useState<Coupon[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: "", discount_type: "percent", discount_value: "", min_order_amount: "0", max_uses: "", expires_at: "" });
  const load = async () => setRows((await supabase.from("coupons").select("*").order("created_at", { ascending: false })).data ?? []);
  useEffect(() => { load(); }, []);
  const save = async (event: FormEvent) => {
    event.preventDefault();
    const { error } = await supabase.from("coupons").insert({
      code: form.code.toUpperCase(), discount_type: form.discount_type, discount_value: Number(form.discount_value),
      min_order_amount: Number(form.min_order_amount), max_uses: form.max_uses ? Number(form.max_uses) : null,
      expires_at: form.expires_at || null, active: true,
    });
    if (error) return alert(error.message);
    setOpen(false); load();
  };
  return <div className="page"><PageHeader title="Coupons" subtitle="Create offers and track coupon usage." action="Add coupon" onAdd={() => setOpen(true)} />
    <DataTable headers={["Code", "Discount", "Minimum", "Usage", "Expiry", "Status"]}>{rows.map((row) => <tr key={row.id}><td><strong>{row.code}</strong></td><td>{row.discount_type === "percent" ? `${row.discount_value}%` : money(row.discount_value)}</td><td>{money(row.min_order_amount)}</td><td>{row.used_count}/{row.max_uses ?? "Unlimited"}</td><td>{row.expires_at ? new Date(row.expires_at).toLocaleDateString("en-IN") : "No expiry"}</td><td><span className={`status ${row.active ? "active" : "cancelled"}`}>{row.active ? "Active" : "Inactive"}</span></td></tr>)}</DataTable>
    {open && <Modal title="Add coupon" close={() => setOpen(false)}><form className="modal-form" onSubmit={save}><label>Coupon code<input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required /></label><div className="form-grid"><label>Type<select value={form.discount_type} onChange={(e) => setForm({ ...form, discount_type: e.target.value })}><option value="percent">Percent</option><option value="fixed">Fixed amount</option></select></label><label>Value<input type="number" min="0" value={form.discount_value} onChange={(e) => setForm({ ...form, discount_value: e.target.value })} required /></label></div><div className="form-grid"><label>Minimum order<input type="number" min="0" value={form.min_order_amount} onChange={(e) => setForm({ ...form, min_order_amount: e.target.value })} /></label><label>Maximum uses<input type="number" min="1" value={form.max_uses} onChange={(e) => setForm({ ...form, max_uses: e.target.value })} /></label></div><label>Expiry date<input type="datetime-local" value={form.expires_at} onChange={(e) => setForm({ ...form, expires_at: e.target.value })} /></label><button className="primary-btn">Save coupon</button></form></Modal>}
  </div>;
}

function SimpleTablePage({ type }: { type: "Orders" | "Payments" | "Users" }) {
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  useEffect(() => {
    (async () => {
      const table = type === "Orders" ? "orders" : type === "Payments" ? "payments" : "profiles";
      const result = await supabase.from(table).select("*").order("created_at", { ascending: false });
      setRows(result.data ?? []);
    })();
  }, [type]);
  const headers = type === "Orders" ? ["Order", "Amount", "Method", "Status", "Date"] : type === "Payments" ? ["Payment", "Order", "Amount", "Method", "Status", "Date"] : ["Customer", "Role", "Joined"];
  return <div className="page"><PageHeader title={type} subtitle={type === "Users" ? "View registered customer accounts." : `Review all ${type.toLowerCase()} records.`} />
    <DataTable headers={headers}>{rows.map((row) => type === "Orders" ? <tr key={String(row.id)}><td><strong>#{String(row.id).slice(0, 8)}</strong></td><td>{money(Number(row.amount))}</td><td>{String(row.payment_method ?? "-")}</td><td><span className={`status ${String(row.status)}`}>{String(row.status)}</span></td><td>{new Date(String(row.created_at)).toLocaleDateString("en-IN")}</td></tr> : type === "Payments" ? <tr key={String(row.id)}><td><strong>#{String(row.id).slice(0, 8)}</strong></td><td>#{String(row.order_id).slice(0, 8)}</td><td>{money(Number(row.amount))}</td><td>{String(row.method)}</td><td><span className={`status ${String(row.status)}`}>{String(row.status)}</span></td><td>{new Date(String(row.created_at)).toLocaleDateString("en-IN")}</td></tr> : <tr key={String(row.id)}><td><strong>{String(row.full_name ?? "Customer")}</strong><small>{String(row.id)}</small></td><td><span className={`status ${String(row.role)}`}>{String(row.role)}</span></td><td>{new Date(String(row.created_at)).toLocaleDateString("en-IN")}</td></tr>)}</DataTable>
  </div>;
}

function PageHeader({ title, subtitle, action, onAdd }: { title: string; subtitle: string; action?: string; onAdd?: () => void }) {
  return <header className="page-head"><div><h1>{title}</h1><p>{subtitle}</p></div>{action && <button className="primary-btn" onClick={onAdd}><Plus size={17} />{action}</button>}</header>;
}

function DataTable({ headers, children }: { headers: string[]; children: React.ReactNode }) {
  return <section className="panel"><div className="table-tools"><div className="search"><Search size={17} /><input placeholder="Search records..." /></div></div><div className="table-wrap"><table><thead><tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div></section>;
}

function Modal({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  return <div className="modal-backdrop"><section className="modal"><div className="modal-head"><h2>{title}</h2><button onClick={close}><X size={20} /></button></div>{children}</section></div>;
}

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [page, setPage] = useState<Page>("Dashboard");
  const [checking, setChecking] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    const check = async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session?.user) {
        const { data: found } = await supabase.from("profiles").select("*").eq("id", data.session.user.id).single();
        if (found?.role === "admin") setProfile(found);
      }
      setChecking(false);
    };
    check();
    const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!session) setProfile(null);
    });
    return () => listener.subscription.unsubscribe();
  }, []);

  const content = useMemo(() => {
    if (page === "Dashboard") return <Dashboard refreshKey={refreshKey} />;
    if (page === "Products") return <ProductsPage refresh={() => setRefreshKey((x) => x + 1)} />;
    if (page === "Categories") return <CategoriesPage />;
    if (page === "Coupons") return <CouponsPage />;
    return <SimpleTablePage type={page as "Orders" | "Payments" | "Users"} />;
  }, [page, refreshKey]);

  if (checking) return <main className="loading-page"><div className="loader" />Loading portal...</main>;
  if (!profile) return <AuthScreen onAuthenticated={setProfile} />;

  const logout = async () => { await supabase.auth.signOut(); setProfile(null); };
  return (
    <div className="app-shell">
      <aside className={sidebarOpen ? "sidebar open" : "sidebar"}>
        <div className="sidebar-brand"><div className="brand-mark small"><ShieldCheck size={22} /></div><span>PORTAL ADMIN</span></div>
        <nav>{navItems.map(({ label, icon: Icon }) => <button key={label} className={page === label ? "active" : ""} onClick={() => { setPage(label); setSidebarOpen(false); }}><Icon size={19} /><span>{label}</span></button>)}</nav>
        <div className="sidebar-bottom"><div className="admin-chip"><div className="avatar">A</div><div><strong>Administrator</strong><span>{profile.full_name ?? "Admin"}</span></div><ChevronDown size={16} /></div><button onClick={logout}><LogOut size={18} />Sign out</button></div>
      </aside>
      <div className="main">
        <header className="topbar"><button className="menu-btn" onClick={() => setSidebarOpen(!sidebarOpen)}><Menu size={21} /></button><div className="topbar-title">Store control center</div><div className="secure-pill"><CheckCircle2 size={15} />Secure admin</div></header>
        {content}
      </div>
    </div>
  );
}
