import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Moon, Package, Plus, Search } from "lucide-react";
import { supabase } from "../lib/supabase";
import { money } from "../lib/format";
import type { PageKey } from "../types";
import { NAV } from "./nav";

type Item = { id: string; label: string; hint?: string; group: string; icon: typeof Package; run: () => void };

/** ⌘K / Ctrl+K: jump to any page, product or action from the keyboard. */
export function CommandPalette({ navigate, toggleTheme }: { navigate: (p: PageKey, params?: Record<string, string>) => void; toggleTheme: () => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [products, setProducts] = useState<{ id: string; name: string; price: number }[]>([]);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((o) => !o); }
    };
    const onOpen = () => setOpen(true);
    addEventListener("keydown", onKey);
    addEventListener("open-palette", onOpen);
    return () => { removeEventListener("keydown", onKey); removeEventListener("open-palette", onOpen); };
  }, []);

  useEffect(() => {
    if (!open) return;
    setQ(""); setActive(0);
    setTimeout(() => input.current?.focus());
    supabase.from("products").select("id,name,price").order("name").then(({ data }) => setProducts(data ?? []));
  }, [open]);

  const close = () => setOpen(false);
  const items = useMemo<Item[]>(() => {
    const all: Item[] = [
      ...NAV.map((n) => ({ id: `go-${n.key}`, label: n.label, group: "Go to", icon: n.icon, run: () => navigate(n.key) })),
      { id: "new-product", label: "New product", group: "Actions", icon: Plus, run: () => navigate("products", { new: "1" }) },
      { id: "new-coupon", label: "New coupon", group: "Actions", icon: Plus, run: () => navigate("coupons", { new: "1" }) },
      { id: "new-category", label: "New category", group: "Actions", icon: Plus, run: () => navigate("categories", { new: "1" }) },
      { id: "theme", label: "Toggle dark mode", group: "Actions", icon: Moon, run: toggleTheme },
      ...products.map((p) => ({ id: p.id, label: p.name, hint: money(p.price), group: "Products", icon: Package, run: () => navigate("products", { edit: p.id }) })),
    ];
    const term = q.trim().toLowerCase();
    return term ? all.filter((i) => i.label.toLowerCase().includes(term)) : all.filter((i) => i.group !== "Products");
  }, [q, products, navigate, toggleTheme]);

  if (!open) return null;

  const run = (i: Item | undefined) => { if (!i) return; close(); i.run(); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
    if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === "Enter") run(items[active]);
    if (e.key === "Escape") close();
  };
  const mark = (label: string) => {
    const term = q.trim();
    const i = term ? label.toLowerCase().indexOf(term.toLowerCase()) : -1;
    return i < 0 ? label : <>{label.slice(0, i)}<mark>{label.slice(i, i + term.length)}</mark>{label.slice(i + term.length)}</>;
  };

  let lastGroup = "";
  return (
    <div className="overlay dialog palette" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="overlay-panel" role="dialog" aria-modal="true" aria-label="Command palette">
        <div className="palette-input">
          <Search size={18} aria-hidden />
          <input
            ref={input} value={q} placeholder="Search pages, products, actions…"
            role="combobox" aria-expanded="true" aria-controls="palette-list" aria-activedescendant={items[active]?.id}
            onChange={(e) => { setQ(e.target.value); setActive(0); }} onKeyDown={onKey}
          />
          <kbd>esc</kbd>
        </div>
        <ul id="palette-list" role="listbox">
          {items.length === 0 && <li className="palette-empty">No matches for “{q}”</li>}
          {items.map((item, idx) => {
            const header = item.group !== lastGroup ? (lastGroup = item.group) : null;
            const Icon = item.icon;
            return (
              <li key={item.id} role="presentation">
                {header && <div className="palette-group">{header}</div>}
                <div id={item.id} role="option" aria-selected={idx === active} className={idx === active ? "palette-item on" : "palette-item"}
                  onMouseMove={() => setActive(idx)} onClick={() => run(item)}>
                  <Icon size={16} /><span>{mark(item.label)}</span>
                  {item.hint && <small>{item.hint}</small>}
                  <ArrowRight size={14} className="go" />
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
