import { useState, type FormEvent } from "react";
import { Eye, EyeOff, Sparkles } from "lucide-react";
import { supabase } from "../lib/supabase";
import { errorText } from "../lib/format";
import { ThemeButton } from "../components/ui";

/** Split-screen sign-in. Sign-up creates a *customer*; an existing admin promotes it. */
export function AuthPage({ notice }: { notice?: string }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "error" | "info"; text: string } | null>(notice ? { tone: "error", text: notice } : null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name } } });
        if (error) throw error;
        setMode("login");
        setMessage({
          tone: "info",
          text: data.session
            ? "Account created. Ask an admin to give it admin access, then sign in."
            : "Check your inbox to confirm your email. Then ask an admin to give the account admin access.",
        });
        if (data.session) await supabase.auth.signOut();
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        // App's auth listener takes over from here and checks the admin role.
      }
    } catch (err) {
      setMessage({ tone: "error", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth">
      <section className="auth-art" aria-hidden>
        <img src="https://images.unsplash.com/photo-1616683693504-3ea7e9ad6fec?auto=format&fit=crop&w=1200&q=75" alt="" />
        <div className="auth-art-copy">
          <span className="eyebrow light">The Graceful Glamourr</span>
          <h1>Run the store <em>beautifully.</em></h1>
          <p>Products, collections, offers, orders and payments, all from the same data the storefront shows.</p>
        </div>
      </section>

      <section className="auth-side">
        <div className="auth-top"><span className="brand"><Sparkles size={18} /> Glamourr Admin</span><ThemeButton /></div>
        <div className="auth-card">
          <h2>{mode === "login" ? "Welcome back" : "Create an account"}</h2>
          <p className="muted">{mode === "login" ? "Sign in with your admin account." : "New accounts start as customers until an admin promotes them."}</p>

          <form onSubmit={submit} noValidate={false}>
            <div className={`collapse ${mode === "signup" ? "open" : ""}`}>
              <div>
                <div className="float">
                  <input id="name" placeholder=" " value={name} onChange={(e) => setName(e.target.value)} required={mode === "signup"} tabIndex={mode === "signup" ? 0 : -1} autoComplete="name" />
                  <label htmlFor="name">Full name</label>
                </div>
              </div>
            </div>
            <div className="float">
              <input id="email" type="email" placeholder=" " value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
              <label htmlFor="email">Email address</label>
            </div>
            <div className="float">
              <input id="password" type={show ? "text" : "password"} placeholder=" " minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete={mode === "login" ? "current-password" : "new-password"} />
              <label htmlFor="password">Password</label>
              <button type="button" className="icon-btn sm reveal-pass" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}>
                {show ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {message && <div className={`notice ${message.tone}`} role="alert">{message.text}</div>}
            <button className="btn primary block" disabled={busy}>{busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}</button>
          </form>

          <button className="link-btn" onClick={() => { setMode(mode === "login" ? "signup" : "login"); setMessage(null); }}>
            {mode === "login" ? "No account yet? Create one" : "Already have an account? Sign in"}
          </button>
        </div>
      </section>
    </main>
  );
}
