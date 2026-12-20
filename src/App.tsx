import { useEffect, useState } from "react";
import { Command, ExternalLink, LogOut, Menu, Sparkles } from "lucide-react";
import { supabase } from "./lib/supabase";
import { usePage } from "./lib/router";
import type { Profile } from "./types";
import { NAV } from "./components/nav";
import { ThemeButton, UiProvider, useTheme } from "./components/ui";
import { CommandPalette } from "./components/CommandPalette";
import { AuthPage } from "./pages/Auth";
import { Dashboard } from "./pages/Dashboard";
import { ProductsPage } from "./pages/Products";
import { CategoriesPage } from "./pages/Categories";
import { CouponsPage } from "./pages/Coupons";
import { OrdersPage } from "./pages/Orders";
import { PaymentsPage } from "./pages/Payments";
import { CustomersPage } from "./pages/Customers";

const STORE_URL = import.meta.env.VITE_STOREFRONT_URL || "http://localhost:3000";

type Gate = { state: "checking" } | { state: "out"; notice?: string } | { state: "in"; profile: Profile };

export default function App() {
  const [gate, setGate] = useState<Gate>({ state: "checking" });

  useEffect(() => {
    // One place decides who is signed in: initial load, sign-in, sign-out and token refresh.
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) return setGate({ state: "out" });
      // defer: calling Supabase inside this callback directly can deadlock the auth lock
      setTimeout(async () => {
        const { data: profile, error } = await supabase.from("profiles").select("*").eq("id", session.user.id).single();
        if (error || !profile) {
          await supabase.auth.signOut();
          const notSetUp = error && ["42501", "42P01", "PGRST205"].includes(error.code);
          return setGate({
            state: "out",
            notice: notSetUp
              ? "Signed in, but the database isn't set up yet. Run supabase/schema.sql in the Supabase SQL Editor, then sign in again."
              : error?.message ?? "No profile found for this account. Run supabase/schema.sql, then sign in again.",
          });
        }
        if (profile.role !== "admin") {
          await supabase.auth.signOut();
          return setGate({ state: "out", notice: "This account doesn't have admin access yet. Ask an admin to grant it from Customers." });
        }
        setGate({ state: "in", profile });
      });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return (
    <UiProvider>
      {gate.state === "checking" && <main className="splash"><span className="spinner" />Opening the studio…</main>}
      {gate.state === "out" && <AuthPage key={gate.notice} notice={gate.notice} />}
      {gate.state === "in" && <Shell profile={gate.profile} />}
    </UiProvider>
  );
}

function Shell({ profile }: { profile: Profile }) {
  const [page, navigate] = usePage();
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const { toggle } = useTheme();
  const name = profile.full_name ?? profile.email ?? "Admin";

  useEffect(() => {
    const onScroll = () => setScrolled(scrollY > 8);
    addEventListener("scroll", onScroll, { passive: true });
    return () => removeEventListener("scroll", onScroll);
  }, []);
  useEffect(() => { setMenuOpen(false); scrollTo({ top: 0 }); }, [page]);

  const current = NAV.find((n) => n.key === page)!;
  document.title = `${current.label} · Glamourr Admin`;

  return (
    <div className="shell">
      <a href="#main" className="skip-link">Skip to content</a>
      <div className="progress" aria-hidden />
      <aside className={menuOpen ? "sidebar open" : "sidebar"} aria-label="Main">
        <div className="brand"><span className="brand-mark"><Sparkles size={16} /></span>Glamourr <em>Admin</em></div>
        <nav>
          {NAV.map(({ key, label, icon: Icon }) => (
            <a key={key} href={`#/${key}`} className={page === key ? "on" : ""} aria-current={page === key ? "page" : undefined}>
              <Icon size={18} /><span>{label}</span>
            </a>
          ))}
        </nav>
        <a className="store-link" href={STORE_URL} target="_blank" rel="noreferrer"><ExternalLink size={16} />Open storefront</a>
        <div className="me">
          <span className="avatar">{name[0].toUpperCase()}</span>
          <div><strong>{name}</strong><small>{profile.email}</small></div>
          <button className="icon-btn" aria-label="Sign out" title="Sign out" onClick={() => supabase.auth.signOut()}><LogOut size={17} /></button>
        </div>
      </aside>
      {menuOpen && <div className="scrim" onClick={() => setMenuOpen(false)} />}

      <div className="main">
        <header className={scrolled ? "topbar glass" : "topbar"}>
          <button className="icon-btn menu-btn" aria-label="Open menu" aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}><Menu size={20} /></button>
          <span className="crumb">{current.label}</span>
          <button className="palette-trigger" onClick={() => dispatchEvent(new Event("open-palette"))}>
            <Command size={15} /><span>Search or jump to…</span><kbd>⌘K</kbd>
          </button>
          <ThemeButton />
        </header>
        <main id="main" tabIndex={-1} key={page} className="view">
          {page === "dashboard" && <Dashboard navigate={navigate} name={name} />}
          {page === "products" && <ProductsPage />}
          {page === "categories" && <CategoriesPage />}
          {page === "coupons" && <CouponsPage />}
          {page === "orders" && <OrdersPage />}
          {page === "payments" && <PaymentsPage navigate={navigate} />}
          {page === "customers" && <CustomersPage me={profile.id} navigate={navigate} />}
        </main>
      </div>
      <CommandPalette navigate={navigate} toggleTheme={toggle} />
    </div>
  );
}
