import { useEffect, useMemo, useState, type FormEvent } from "react";
import { FileSpreadsheet, ImagePlus, Pencil, Star, Trash2, Upload } from "lucide-react";
import { IMAGE_BUCKET, supabase } from "../lib/supabase";
import { discountOf, errorText, imgUrl, money, slugify } from "../lib/format";
import { useParam } from "../lib/router";
import { GST_RATES, SHAPES, type Category, type Product } from "../types";
import { DataTable, Field, Overlay, PageHeader, Segmented, Status, Switch, Toolbar, useRows, useUi } from "../components/ui";
import { BulkUpload } from "../components/BulkUpload";

type Draft = Omit<Product, "id" | "created_at" | "gallery"> & { id?: string; gallery: string };

const blank = (): Draft => ({
  slug: "", name: "", description: "", category_id: null, origin: "", price: 0, price_was: null,
  rating: 0, shape: "drop", color: "#c84d72", image: "", gallery: "", stock: 0, status: "active", featured: false,
  sku: "", hsn_code: "", gst_rate: 18, barcode: "", weight_grams: null,
});

export function ProductsPage() {
  const { toast, confirm } = useUi();
  const [q, setQ] = useParam("q");
  const [status, setStatus] = useParam("status", "all");
  const [cat, setCat] = useParam("category", "all");
  const [editId, setEditId] = useParam("edit");
  const [isNew, setIsNew] = useParam("new");
  const [bulk, setBulk] = useParam("bulk");
  const [categories, setCategories] = useState<Category[]>([]);
  const { rows, loading, error, reload } = useRows<Product>(
    () => supabase.from("products").select("*").order("created_at", { ascending: false }),
  );

  useEffect(() => {
    supabase.from("categories").select("*").order("sort_order").then(({ data }) => setCategories(data ?? []));
  }, []);

  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? "Uncategorised";
  const filtered = useMemo(() => rows.filter((p) =>
    (status === "all" || (status === "low" ? p.stock <= 5 : p.status === status)) &&
    (cat === "all" || p.category_id === cat) &&
    (!q || `${p.name} ${p.slug} ${p.sku} ${p.hsn_code ?? ""} ${p.barcode ?? ""} ${p.origin ?? ""}`.toLowerCase().includes(q.toLowerCase())),
  ), [rows, q, status, cat]);

  const editing = isNew ? blank() : rows.find((p) => p.id === editId);
  const closeEditor = () => { setEditId(""); setIsNew(""); };

  const remove = async (p: Product) => {
    const ok = await confirm({ title: `Delete “${p.name}”?`, body: "It disappears from the storefront straight away. Past orders keep their copy of the name and price.", confirm: "Delete", danger: true });
    if (!ok) return;
    const { error: err } = await supabase.from("products").delete().eq("id", p.id);
    if (err) return toast(errorText(err), { tone: "error" });
    toast("Product deleted");
    reload();
  };

  const quickToggle = async (p: Product) => {
    const next = p.status === "active" ? "draft" : "active";
    const { error: err } = await supabase.from("products").update({ status: next }).eq("id", p.id);
    if (err) return toast(errorText(err), { tone: "error" });
    toast(next === "active" ? `${p.name} is live on the store` : `${p.name} is hidden from the store`);
    reload();
  };

  return (
    <div className="page">
      <PageHeader eyebrow="Catalogue" title="Products" subtitle="Everything here is what shoppers see on the storefront." action="Add product" onAction={() => setIsNew("1")}>
        {!bulk && <button className="btn ghost" onClick={() => setBulk("1")}><FileSpreadsheet size={17} />Bulk upload</button>}
      </PageHeader>
      {bulk && <BulkUpload categories={categories} onClose={() => setBulk("")} onSaved={reload} />}
      <section className="panel">
        <Toolbar search={q} onSearch={setQ} placeholder="Search name, SKU, HSN, barcode…">
          <Segmented label="Status" value={status} onChange={setStatus} options={[
            { value: "all", label: "All", count: rows.length },
            { value: "active", label: "Live", count: rows.filter((p) => p.status === "active").length },
            { value: "draft", label: "Draft", count: rows.filter((p) => p.status === "draft").length },
            { value: "low", label: "Low stock", count: rows.filter((p) => p.stock <= 5).length },
          ]} />
          <select className="select" aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}>
            <option value="all">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Toolbar>
        <DataTable headers={["Product", "SKU / HSN", "Category", "Price", "Stock", "Status", ""]} loading={loading} error={error} onRetry={reload} empty={filtered.length === 0}>
          {filtered.map((p) => (
            <tr key={p.id}>
              <td>
                <div className="product-cell">
                  {p.image ? <img src={imgUrl(p.image, 96)} alt="" loading="lazy" /> : <span className="thumb-blank" style={{ background: p.color ?? undefined }} />}
                  <div>
                    <strong>{p.name}{p.featured && <Star size={12} className="featured" aria-label="Featured" />}</strong>
                    <small>/{p.slug}{p.origin ? ` · ${p.origin}` : ""}</small>
                  </div>
                </div>
              </td>
              <td>
                <code>{p.sku}</code>
                <small>{p.hsn_code ? `HSN ${p.hsn_code} · GST ${Number(p.gst_rate)}%` : <span className="warn-text">HSN missing</span>}</small>
              </td>
              <td>{catName(p.category_id)}</td>
              <td>
                <strong>{money(p.price)}</strong>
                {discountOf(p.price, p.price_was) > 0 && <small><s>{money(p.price_was)}</s> · {discountOf(p.price, p.price_was)}% off</small>}
              </td>
              <td><span className={p.stock === 0 ? "stock-pill out" : p.stock <= 5 ? "stock-pill" : ""}>{p.stock}</span></td>
              <td><button className="status-btn" title="Click to toggle" onClick={() => quickToggle(p)}><Status value={p.status === "active" ? "live" : "draft"} /></button></td>
              <td className="row-actions">
                <button className="icon-btn" aria-label={`Edit ${p.name}`} onClick={() => setEditId(p.id)}><Pencil size={16} /></button>
                <button className="icon-btn danger" aria-label={`Delete ${p.name}`} onClick={() => remove(p)}><Trash2 size={16} /></button>
              </td>
            </tr>
          ))}
        </DataTable>
      </section>

      {editing && (
        <ProductEditor
          key={editing.id ?? "new"}
          initial={editing.id ? { ...editing, gallery: (editing as Product).gallery.join("\n") } as Draft : (editing as Draft)}
          categories={categories}
          onClose={closeEditor}
          onSaved={(msg) => { toast(msg); closeEditor(); reload(); }}
        />
      )}
    </div>
  );
}

function ProductEditor({ initial, categories, onClose, onSaved }: {
  initial: Draft; categories: Category[]; onClose: () => void; onSaved: (msg: string) => void;
}) {
  const { toast } = useUi();
  const [f, setF] = useState<Draft>(initial);
  const [slugTouched, setSlugTouched] = useState(Boolean(initial.id));
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setF((x) => ({ ...x, [k]: v }));

  const upload = async (file: File) => {
    setUploading(true);
    const path = `${slugify(f.name || "product")}-${Date.now()}.${file.name.split(".").pop()}`;
    const { error } = await supabase.storage.from(IMAGE_BUCKET).upload(path, file, { cacheControl: "31536000", upsert: false });
    setUploading(false);
    if (error) return toast(errorText(error), { tone: "error" });
    set("image", supabase.storage.from(IMAGE_BUCKET).getPublicUrl(path).data.publicUrl);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (f.price_was !== null && f.price_was > 0 && f.price_was <= f.price) {
      return toast("“Was” price should be higher than the price, or left empty.", { tone: "error" });
    }
    setBusy(true);
    const { id, ...rest } = f;
    const row = {
      ...rest,
      slug: slugify(f.slug || f.name),
      description: f.description || null,
      origin: f.origin || null,
      image: f.image || null,
      price_was: f.price_was || null,
      sku: f.sku.trim().toUpperCase() || null,
      hsn_code: f.hsn_code?.trim() || null,
      barcode: f.barcode?.trim() || null,
      weight_grams: f.weight_grams || null,
      gallery: f.gallery.split(/\s*\n\s*/).map((s) => s.trim()).filter(Boolean),
    };
    const { error } = id
      ? await supabase.from("products").update(row).eq("id", id)
      : await supabase.from("products").insert(row);
    setBusy(false);
    if (error) {
      const msg = error.code === "23505"
        ? (error.message.includes("sku") ? "Another product already uses this SKU." : "Another product already uses this slug.")
        : error.code === "23514"
          ? (error.message.includes("hsn") ? "HSN code must be 4, 6 or 8 digits." : error.message.includes("barcode") ? "Barcode must be 8–14 digits." : errorText(error))
          : errorText(error);
      return toast(msg, { tone: "error" });
    }
    onSaved(id ? "Product updated" : "Product created");
  };

  return (
    <Overlay
      title={f.id ? "Edit product" : "New product"}
      subtitle={f.id ? `/products/${f.slug}` : "It goes live on the storefront when status is Live."}
      onClose={onClose}
      footer={<>
        <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        <button className="btn primary" form="product-form" disabled={busy || uploading}>{busy ? "Saving…" : "Save product"}</button>
      </>}
    >
      <form id="product-form" className="form" onSubmit={save}>
        <div className="image-drop">
          {f.image ? <img src={imgUrl(f.image, 400)} alt="" /> : <div className="image-empty" style={{ background: f.color ?? undefined }}><ImagePlus size={26} /></div>}
          <div className="image-controls">
            <label className="btn ghost sm">
              <Upload size={15} />{uploading ? "Uploading…" : "Upload photo"}
              <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
            </label>
            <input className="input" placeholder="…or paste an image URL / Unsplash id" value={f.image ?? ""} onChange={(e) => set("image", e.target.value)} />
          </div>
        </div>

        <Field label="Name" wide><input className="input" required value={f.name} onChange={(e) => { set("name", e.target.value); if (!slugTouched) set("slug", slugify(e.target.value)); }} /></Field>
        <Field label="Slug" hint="Used in the store URL" wide><input className="input" required value={f.slug} onChange={(e) => { setSlugTouched(true); set("slug", e.target.value); }} /></Field>
        <Field label="Description" wide><textarea className="input" rows={3} value={f.description ?? ""} onChange={(e) => set("description", e.target.value)} /></Field>

        <fieldset className="wide group">
          <legend>Identification & tax</legend>
          <Field label="SKU" hint="Your stock code. Leave blank to auto-create GG-<SLUG>.">
            <input className="input mono" value={f.sku} maxLength={40} pattern="[A-Za-z0-9._\-]+" title="Letters, numbers, dot, dash, underscore" onChange={(e) => set("sku", e.target.value.toUpperCase())} />
          </Field>
          <Field label="HSN code" hint="4, 6 or 8 digits. Needed on GST invoices.">
            <input className="input mono" inputMode="numeric" required pattern="[0-9]{4}([0-9]{2}){0,2}" title="4, 6 or 8 digits" value={f.hsn_code ?? ""} onChange={(e) => set("hsn_code", e.target.value.replace(/\D/g, "").slice(0, 8))} list="hsn-suggestions" />
            <datalist id="hsn-suggestions">
              <option value="330499">Skin care / beauty preparations</option>
              <option value="330410">Lip make-up</option>
              <option value="330420">Eye make-up</option>
              <option value="330300">Perfumes & toilet waters</option>
              <option value="330590">Other hair preparations</option>
              <option value="330510">Shampoos</option>
              <option value="340130">Skin-washing preparations</option>
            </datalist>
          </Field>
          <Field label="GST rate" hint="Included in the price. Confirm with your CA.">
            <select className="input" value={f.gst_rate} onChange={(e) => set("gst_rate", Number(e.target.value))}>
              {[...new Set([...GST_RATES, Number(f.gst_rate)])].sort((a, b) => a - b).map((r) => <option key={r} value={r}>{r}%</option>)}
            </select>
          </Field>
          <Field label="Barcode (EAN / UPC)" hint="8–14 digits, optional">
            <input className="input mono" inputMode="numeric" pattern="[0-9]{8,14}" title="8 to 14 digits" value={f.barcode ?? ""} onChange={(e) => set("barcode", e.target.value.replace(/\D/g, "").slice(0, 14))} />
          </Field>
          <Field label="Weight (g)" hint="Packed weight, for shipping">
            <input className="input" type="number" min="1" value={f.weight_grams ?? ""} onChange={(e) => set("weight_grams", e.target.value ? Number(e.target.value) : null)} />
          </Field>
          {f.price > 0 && (
            <div className="tax-preview">
              <span>Taxable value</span><strong>{money(f.price / (1 + f.gst_rate / 100))}</strong>
              <span>GST {f.gst_rate}%</span><strong>{money(f.price - f.price / (1 + f.gst_rate / 100))}</strong>
            </div>
          )}
        </fieldset>

        <Field label="Price (₹)" hint="Selling price, GST included"><input className="input" type="number" min="0" step="1" required value={f.price} onChange={(e) => set("price", Number(e.target.value))} /></Field>
        <Field label="Was (₹)" hint="Shows a strike-through and % off"><input className="input" type="number" min="0" step="1" value={f.price_was ?? ""} onChange={(e) => set("price_was", e.target.value ? Number(e.target.value) : null)} /></Field>
        <Field label="Stock"><input className="input" type="number" min="0" required value={f.stock} onChange={(e) => set("stock", Number(e.target.value))} /></Field>
        <Field label="Category">
          <select className="input" value={f.category_id ?? ""} onChange={(e) => set("category_id", e.target.value || null)}>
            <option value="">Uncategorised</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="Origin" hint="e.g. South Korea"><input className="input" value={f.origin ?? ""} onChange={(e) => set("origin", e.target.value)} /></Field>
        <Field label="Rating"><input className="input" type="number" min="0" max="5" step="0.1" value={f.rating} onChange={(e) => set("rating", Number(e.target.value))} /></Field>
        <Field label="Bottle shape" hint="Drives the storefront illustration">
          <select className="input" value={f.shape ?? ""} onChange={(e) => set("shape", (e.target.value || null) as Draft["shape"])}>
            {SHAPES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
        <Field label="Brand colour">
          <div className="color-field">
            <input type="color" value={f.color ?? "#c84d72"} onChange={(e) => set("color", e.target.value)} aria-label="Pick colour" />
            <input className="input" value={f.color ?? ""} pattern="^#[0-9a-fA-F]{6}$" onChange={(e) => set("color", e.target.value)} />
          </div>
        </Field>
        <Field label="Gallery" hint="One image URL or Unsplash id per line. The first one shows on hover." wide>
          <textarea className="input mono" rows={3} value={f.gallery} onChange={(e) => set("gallery", e.target.value)} />
        </Field>

        <div className="wide switch-row">
          <Switch label="Live on the storefront" checked={f.status === "active"} onChange={(v) => set("status", v ? "active" : "draft")} />
          <Switch label="Featured" checked={f.featured} onChange={(v) => set("featured", v)} />
        </div>
      </form>
    </Overlay>
  );
}
