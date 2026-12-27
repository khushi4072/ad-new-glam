import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle, CheckCircle2, Info, Moon, Plus, Search, Sun, X } from "lucide-react";
import { errorText } from "../lib/format";

/* ---------------------------------------------------------------------------
   Data loading: one hook for every list page (loading / error / reload)
--------------------------------------------------------------------------- */
export function useRows<T>(loader: () => PromiseLike<{ data: T[] | null; error: unknown }>, deps: unknown[] = []) {
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const reload = useCallback(async () => {
    setLoading(true);
    const { data, error: err } = await loaderRef.current();
    setError(err ? errorText(err) : "");
    setRows(data ?? []);
    setLoading(false);
  }, []);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { reload(); }, deps);
  return { rows, setRows, loading, error, reload };
}

/* ---------------------------------------------------------------------------
   Toasts (with an optional action button), announced to screen readers
--------------------------------------------------------------------------- */
type Tone = "success" | "error" | "info";
type Toast = { id: number; text: string; tone: Tone; action?: { label: string; run: () => void } };
type ToastFn = (text: string, opts?: { tone?: Tone; action?: Toast["action"] }) => void;

type ConfirmOpts = { title: string; body?: string; confirm?: string; danger?: boolean };
const UiContext = createContext<{ toast: ToastFn; confirm: (o: ConfirmOpts) => Promise<boolean> } | null>(null);

export function UiProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [ask, setAsk] = useState<(ConfirmOpts & { resolve: (ok: boolean) => void }) | null>(null);

  const dismiss = (id: number) => setToasts((t) => t.filter((x) => x.id !== id));
  const toast: ToastFn = useCallback((text, opts = {}) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, tone: opts.tone ?? "success", action: opts.action }]);
    setTimeout(() => dismiss(id), opts.tone === "error" ? 6000 : 3800);
  }, []);
  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setAsk({ ...o, resolve })), []);
  const answer = (ok: boolean) => { ask?.resolve(ok); setAsk(null); };

  const icons = { success: CheckCircle2, error: AlertTriangle, info: Info };
  return (
    <UiContext.Provider value={{ toast, confirm }}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => {
          const Icon = icons[t.tone];
          return (
            <div key={t.id} className={`toast ${t.tone}`}>
              <Icon size={18} />
              <span>{t.text}</span>
              {t.action && <button className="toast-action" onClick={() => { t.action!.run(); dismiss(t.id); }}>{t.action.label}</button>}
              <button className="icon-btn sm" aria-label="Dismiss" onClick={() => dismiss(t.id)}><X size={15} /></button>
            </div>
          );
        })}
      </div>
      {ask && (
        <Overlay title={ask.title} onClose={() => answer(false)} variant="dialog">
          <div className="dialog-body">
            {ask.body && <p>{ask.body}</p>}
            <div className="dialog-actions">
              <button className="btn ghost" onClick={() => answer(false)}>Cancel</button>
              <button className={`btn ${ask.danger ? "danger" : "primary"}`} autoFocus onClick={() => answer(true)}>{ask.confirm ?? "Confirm"}</button>
            </div>
          </div>
        </Overlay>
      )}
    </UiContext.Provider>
  );
}

export const useUi = () => {
  const ctx = useContext(UiContext);
  if (!ctx) throw new Error("useUi must be used inside <UiProvider>");
  return ctx;
};

/* ---------------------------------------------------------------------------
   Overlay: slide-over drawer or centred dialog.
   Focus trap, Esc to close, scroll lock, focus returns to the opener.
--------------------------------------------------------------------------- */
export function Overlay({ title, subtitle, onClose, children, variant = "drawer", footer }: {
  title: string; subtitle?: string; onClose: () => void; children: ReactNode; variant?: "drawer" | "dialog"; footer?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const focusables = () =>
      [...el.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])')];
    if (!el.contains(document.activeElement)) (focusables()[1] ?? focusables()[0])?.focus();
    document.body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); closeRef.current(); }
      if (e.key !== "Tab") return;
      const list = focusables();
      const first = list[0], last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    };
    el.addEventListener("keydown", onKey);
    return () => {
      el.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      opener?.focus?.();
    };
  }, []);

  return (
    <div className={`overlay ${variant}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="overlay-panel" role="dialog" aria-modal="true" aria-labelledby="overlay-title">
        <header className="overlay-head">
          <div>
            <h2 id="overlay-title">{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><X size={19} /></button>
        </header>
        <div className="overlay-body">{children}</div>
        {footer && <footer className="overlay-foot">{footer}</footer>}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
   Page building blocks
--------------------------------------------------------------------------- */
export function PageHeader({ eyebrow, title, subtitle, action, onAction, children }: {
  eyebrow?: string; title: string; subtitle: string; action?: string; onAction?: () => void; children?: ReactNode;
}) {
  return (
    <header className="page-head reveal">
      <div>
        {eyebrow && <span className="eyebrow">{eyebrow}</span>}
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <div className="page-actions">
        {children}
        {action && <button className="btn primary" onClick={onAction}><Plus size={17} />{action}</button>}
      </div>
    </header>
  );
}

export function Toolbar({ search, onSearch, placeholder = "Search…", children }: {
  search: string; onSearch: (v: string) => void; placeholder?: string; children?: ReactNode;
}) {
  return (
    <div className="toolbar">
      <label className="search">
        <Search size={16} aria-hidden />
        <span className="sr-only">Search</span>
        <input type="search" value={search} placeholder={placeholder} onChange={(e) => onSearch(e.target.value)} />
      </label>
      {children}
    </div>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string; count?: number }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="radio" aria-checked={value === o.value} className={value === o.value ? "on" : ""} onClick={() => onChange(o.value)}>
          {o.label}{o.count !== undefined && <span className="count">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function DataTable({ headers, loading, error, empty, children, onRetry }: {
  headers: string[]; loading: boolean; error?: string; empty: boolean; children: ReactNode; onRetry?: () => void;
}) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{headers.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
        <tbody>
          {loading
            ? Array.from({ length: 5 }, (_, r) => (
                <tr key={r} className="skeleton-row">{headers.map((_, c) => <td key={c}><span className="skeleton" /></td>)}</tr>
              ))
            : children}
        </tbody>
      </table>
      {!loading && error && (
        <div className="empty error">
          <AlertTriangle size={22} />
          <strong>Could not load this list</strong>
          <span>{error}</span>
          {onRetry && <button className="btn ghost sm" onClick={onRetry}>Try again</button>}
        </div>
      )}
      {!loading && !error && empty && <div className="empty"><strong>Nothing here yet</strong><span>Records you add will appear here.</span></div>}
    </div>
  );
}

export const Status = ({ value }: { value: string }) => <span className={`status ${value}`}>{value}</span>;

export function Field({ label, hint, children, wide }: { label: string; hint?: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={wide ? "field wide" : "field"}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <small className="field-hint">{hint}</small>}
    </label>
  );
}

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="track" aria-hidden><span className="thumb" /></span>
      <span>{label}</span>
    </label>
  );
}

/* ---------------------------------------------------------------------------
   Theme: same storage key and circular reveal as the storefront
--------------------------------------------------------------------------- */
const THEME_KEY = "gg_admin_theme";
export function useTheme() {
  const [theme, setTheme] = useState<"light" | "dark">(() => (document.documentElement.dataset.theme as "light" | "dark") || "light");
  const apply = (next: "light" | "dark") => {
    document.documentElement.dataset.theme = next;
    localStorage.setItem(THEME_KEY, next);
    setTheme(next);
  };
  const toggle = (e?: React.MouseEvent) => {
    const next = theme === "light" ? "dark" : "light";
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } };
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!doc.startViewTransition || reduce || !e) return apply(next);
    const { clientX: x, clientY: y } = e;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    doc.startViewTransition(() => apply(next)).ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 600, easing: "cubic-bezier(.2,.8,.2,1)", pseudoElement: "::view-transition-new(root)" },
      );
    });
  };
  return { theme, toggle };
}

export function ThemeButton() {
  const { theme, toggle } = useTheme();
  return (
    <button className="icon-btn" onClick={toggle} aria-label={`Switch to ${theme === "light" ? "dark" : "light"} mode`}>
      {theme === "light" ? <Moon size={18} /> : <Sun size={18} />}
    </button>
  );
}
