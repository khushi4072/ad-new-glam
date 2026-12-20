import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Pencil, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabase";
import { errorText, imgUrl, slugify } from "../lib/format";
import { useParam } from "../lib/router";
import type { Category } from "../types";
import { DataTable, Field, Overlay, PageHeader, Toolbar, useRows, useUi } from "../components/ui";

type Draft = Partial<Category> & { name: string; slug: string };

export function CategoriesPage() {
  const { toast, confirm } = useUi();
  const [q, setQ] = useParam("q");
  const [isNew, setIsNew] = useParam("new");
  const [editing, setEditing] = useState<Draft | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const { rows, loading, error, reload } = useRows<Category>(() => supabase.from("categories").select("*").order("sort_order").order("name"));

  useEffect(() => { if (isNew) { setEditing({ name: "", slug: "", sort_order: rows.length }); setIsNew(""); } }, [isNew, rows.length, setIsNew]);
  useEffect(() => {
    supabase.from("products").select("category_id").then(({ data }) => {
      const c: Record<string, number> = {};
      (data ?? []).forEach((p) => { if (p.category_id) c[p.category_id] = (c[p.category_id] ?? 0) + 1; });
      setCounts(c);
    });
  }, [rows]);

  const filtered = useMemo(() => rows.filter((c) => !q || `${c.name} ${c.slug}`.toLowerCase().includes(q.toLowerCase())), [rows, q]);

  const remove = async (c: Category) => {
    const n = counts[c.id] ?? 0;
    const ok = await confirm({ title: `Delete “${c.name}”?`, body: n ? `${n} product(s) will become uncategorised.` : "No products use it.", confirm: "Delete", danger: true });
    if (!ok) return;
    const { error: err } = await supabase.from("categories").delete().eq("id", c.id);
    if (err) return toast(errorText(err), { tone: "error" });
    toast("Category deleted"); reload();
  };

  return (
    <div className="page">
      <PageHeader eyebrow="Catalogue" title="Categories" subtitle="The collections shoppers filter by. The slug is what the storefront uses as its id." action="Add category" onAction={() => setEditing({ name: "", slug: "", sort_order: rows.length })} />
      <section className="panel">
        <Toolbar search={q} onSearch={setQ} placeholder="Search categories…" />
        <DataTable headers={["Category", "Slug", "Products", "Order", ""]} loading={loading} error={error} onRetry={reload} empty={filtered.length === 0}>
          {filtered.map((c) => (
            <tr key={c.id}>
              <td><div className="product-cell">{c.image ? <img src={imgUrl(c.image, 96)} alt="" /> : <span className="thumb-blank" />}<div><strong>{c.name}</strong><small>{c.description ?? "No tagline"}</small></div></div></td>
              <td><code>{c.slug}</code></td>
              <td>{counts[c.id] ?? 0}</td>
              <td>{c.sort_order}</td>
              <td className="row-actions">
                <button className="icon-btn" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}><Pencil size={16} /></button>
                <button className="icon-btn danger" aria-label={`Delete ${c.name}`} onClick={() => remove(c)}><Trash2 size={16} /></button>
              </td>
            </tr>
          ))}
        </DataTable>
      </section>
      {editing && <CategoryEditor initial={editing} onClose={() => setEditing(null)} onSaved={(m) => { toast(m); setEditing(null); reload(); }} />}
    </div>
  );
}

function CategoryEditor({ initial, onClose, onSaved }: { initial: Draft; onClose: () => void; onSaved: (m: string) => void }) {
  const { toast } = useUi();
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const row = { name: f.name, slug: slugify(f.slug || f.name), description: f.description || null, image: f.image || null, sort_order: Number(f.sort_order ?? 0) };
    const { error } = f.id ? await supabase.from("categories").update(row).eq("id", f.id) : await supabase.from("categories").insert(row);
    setBusy(false);
    if (error) return toast(error.code === "23505" ? "That slug is already taken." : errorText(error), { tone: "error" });
    onSaved(f.id ? "Category updated" : "Category created");
  };
  return (
    <Overlay title={f.id ? "Edit category" : "New category"} onClose={onClose} footer={<>
      <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" form="cat-form" disabled={busy}>{busy ? "Saving…" : "Save category"}</button>
    </>}>
      <form id="cat-form" className="form" onSubmit={save}>
        <Field label="Name" wide><input className="input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value, slug: f.id ? f.slug : slugify(e.target.value) })} /></Field>
        <Field label="Slug" hint="Storefront id, e.g. skincare" wide><input className="input" required value={f.slug} onChange={(e) => setF({ ...f, slug: e.target.value })} /></Field>
        <Field label="Tagline" wide><textarea className="input" rows={2} value={f.description ?? ""} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Tile image" hint="URL or Unsplash id"><input className="input" value={f.image ?? ""} onChange={(e) => setF({ ...f, image: e.target.value })} /></Field>
        <Field label="Sort order" hint="Lower comes first"><input className="input" type="number" value={f.sort_order ?? 0} onChange={(e) => setF({ ...f, sort_order: Number(e.target.value) })} /></Field>
      </form>
    </Overlay>
  );
}
