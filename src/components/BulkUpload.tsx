import { useEffect, useMemo, useState } from "react";
import { Download, FileSpreadsheet, FolderOpen, Images, Upload, X } from "lucide-react";
import { IMAGE_BUCKET, supabase } from "../lib/supabase";
import { MAX_IMAGE_MB, planUpload, TEMPLATE, type ExistingProduct, type ImageSource, type RowPlan } from "../lib/bulk";
import { errorText, imgUrl, money } from "../lib/format";
import type { Category } from "../types";
import { Switch, useUi } from "./ui";

type Result = { state: "saving" | "done" | "failed"; message?: string };
const PARALLEL = 3;
const PAGE = 1000; // Supabase returns at most 1000 rows per request

async function loadExisting() {
  const all: ExistingProduct[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from("products").select("id,slug,sku,price,price_was").order("id").range(from, from + PAGE - 1);
    if (error) throw error;
    all.push(...data);
    if (data.length < PAGE) return all;
  }
}

async function readText(file: File) {
  const bytes = await file.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return new TextDecoder("windows-1252").decode(bytes); } // Excel's plain "CSV" on Windows
}

async function saveRow(plan: RowPlan) {
  const bucket = supabase.storage.from(IMAGE_BUCKET);
  const uploaded: string[] = [];
  const toUrl = async (src: ImageSource) => {
    if (typeof src === "string") return src;
    const path = `${plan.slug}-${crypto.randomUUID()}.${src.name.split(".").pop()!.toLowerCase()}`;
    const { error } = await bucket.upload(path, src, { cacheControl: "31536000", contentType: src.type, upsert: false });
    if (error) throw new Error(`${src.name}: ${errorText(error)}`);
    uploaded.push(path);
    return bucket.getPublicUrl(path).data.publicUrl;
  };
  try {
    const row: Record<string, unknown> = { ...plan.values };
    if (plan.image) row.image = await toUrl(plan.image);
    if (plan.gallery) {
      const urls: string[] = [];
      for (const g of plan.gallery) urls.push(await toUrl(g));
      row.gallery = urls;
    }
    if (plan.existing) {
      if (!Object.keys(row).length) return;
      const { data, error } = await supabase.from("products").update(row).eq("id", plan.existing.id).select("id");
      if (error) throw error;
      if (!data.length) throw new Error("This product no longer exists");
    } else {
      const { error } = await supabase.from("products").insert(row);
      if (error) throw error.code === "23505" ? new Error("This SKU or slug already exists") : error;
    }
  } catch (e) {
    if (uploaded.length) await bucket.remove(uploaded); // don't leave orphan photos behind
    throw e;
  }
}

function Thumb({ src }: { src?: ImageSource }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!(src instanceof File)) { setUrl(imgUrl(src, 96)); return; }
    const u = URL.createObjectURL(src);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [src]);
  return url ? <img src={url} alt="" loading="lazy" /> : <span className="thumb-blank" />;
}

export function BulkUpload({ categories, onClose, onSaved }: { categories: Category[]; onClose: () => void; onSaved: () => void }) {
  const { toast, confirm } = useUi();
  const [csv, setCsv] = useState<{ name: string; text: string } | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [existing, setExisting] = useState<ExistingProduct[]>([]);
  const [updateExisting, setUpdateExisting] = useState(false);
  const [results, setResults] = useState<Record<number, Result>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [busy]);

  const { plan, problem } = useMemo(() => {
    if (!csv) return { plan: null, problem: "" };
    try { return { plan: planUpload(csv.text, files, categories, existing), problem: "" }; }
    catch (e) { return { plan: null, problem: errorText(e) }; }
  }, [csv, files, categories, existing]);

  const pickCsv = async (file: File) => {
    if (!/\.(csv|tsv|txt)$/i.test(file.name)) {
      return toast("Choose a CSV file. In Excel or Google Sheets, save or download the sheet as CSV.", { tone: "error" });
    }
    try {
      const [text, current] = await Promise.all([readText(file), loadExisting()]);
      setExisting(current);
      setResults({});
      setCsv({ name: file.name, text });
    } catch (e) { toast(errorText(e), { tone: "error" }); }
  };

  const addFiles = (list: FileList) => {
    const images = [...list].filter((f) => f.type.startsWith("image/"));
    if (!images.length) return toast("No images found in that selection.", { tone: "error" });
    // picking the same file again replaces it
    const id = (f: File) => f.webkitRelativePath || f.name;
    setFiles((old) => [...old.filter((f) => !images.some((n) => id(n) === id(f))), ...images]);
  };

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob([TEMPLATE], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "products-template.csv" });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const rows = plan?.plans ?? [];
  const isSkipped = (p: RowPlan) => Boolean(p.existing) && !updateExisting;
  const bad = rows.filter((p) => !isSkipped(p) && p.errors.length && results[p.line]?.state !== "done");
  const ready = rows.filter((p) => !isSkipped(p) && !p.errors.length && results[p.line]?.state !== "done");
  const skipped = rows.filter((p) => isSkipped(p) && results[p.line]?.state !== "done");
  const done = rows.filter((p) => results[p.line]?.state === "done");
  const failed = rows.filter((p) => results[p.line]?.state === "failed");

  const run = async () => {
    const updates = ready.filter((p) => p.existing).length;
    const live = ready.filter((p) => p.values.status === "active").length;
    const ok = await confirm({
      title: `Upload ${ready.length} product${ready.length === 1 ? "" : "s"}?`,
      body: `${ready.length - updates} new, ${updates} updated. ${live} set to live on the storefront.${bad.length ? ` ${bad.length} with errors will be left out.` : ""}`,
      confirm: "Upload",
    });
    if (!ok) return;
    setBusy(true);
    const queue = [...ready];
    let saved = 0, errors = 0;
    const mark = (line: number, r: Result) => setResults((x) => ({ ...x, [line]: r }));
    const worker = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        mark(p.line, { state: "saving" });
        try { await saveRow(p); saved++; mark(p.line, { state: "done" }); }
        catch (e) { errors++; mark(p.line, { state: "failed", message: errorText(e) }); }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    setBusy(false);
    if (saved) onSaved();
    toast(errors ? `${saved} saved, ${errors} failed. See the reasons in the list.` : `${saved} product${saved === 1 ? "" : "s"} saved`, { tone: errors ? "error" : "success" });
  };

  const badge = (p: RowPlan) => {
    const r = results[p.line];
    if (r?.state === "done") return <span className="status completed">saved</span>;
    if (r?.state === "saving") return <span className="status processing">saving…</span>;
    if (isSkipped(p)) return <span className="status customer">skip</span>;
    if (r?.state === "failed") return <span className="status failed">failed</span>;
    if (p.errors.length) return <span className="status failed">fix</span>;
    return <span className="status active">{p.existing ? "update" : "new"}</span>;
  };

  return (
    <section className="panel" aria-labelledby="bulk-title">
      <header className="panel-head">
        <div>
          <h2 id="bulk-title">Bulk upload</h2>
          <p>Add many products from one CSV sheet, with their photos. You can check every row before anything is saved.</p>
        </div>
        <button className="icon-btn" aria-label="Close bulk upload" disabled={busy} onClick={onClose}><X size={19} /></button>
      </header>

      <div className="bulk-steps">
        <div>
          <strong>1. Fill in the sheet</strong>
          <p>Only name and price are required. Rows without a status are saved as drafts.</p>
          <button className="btn ghost sm" onClick={downloadTemplate}><Download size={15} />Download template</button>
        </div>
        <div>
          <strong>2. Choose the CSV</strong>
          <p>{csv ? `${csv.name}${plan ? ` · ${rows.length} rows` : ""}` : "From Excel or Google Sheets, save as CSV (UTF-8)."}</p>
          <label className={`btn ghost sm${busy ? " disabled" : ""}`}>
            <FileSpreadsheet size={15} />{csv ? "Change CSV" : "Choose CSV"}
            <input className="sr-only" type="file" accept=".csv,.tsv,.txt,text/csv" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) pickCsv(f); }} />
          </label>
        </div>
        <div>
          <strong>3. Add the photos</strong>
          <p>{files.length ? `${files.length} photos selected` : <>Put file names in the sheet, or name photos by SKU: <code>SKU.jpg</code>, <code>SKU-2.jpg</code>. Max {MAX_IMAGE_MB} MB each.</>}</p>
          <div className="bulk-buttons">
            <label className={`btn ghost sm${busy ? " disabled" : ""}`}>
              <Images size={15} />Photos
              <input className="sr-only" type="file" accept="image/*" multiple disabled={busy} onChange={(e) => { if (e.target.files?.length) addFiles(e.target.files); e.target.value = ""; }} />
            </label>
            <label className={`btn ghost sm${busy ? " disabled" : ""}`}>
              <FolderOpen size={15} />Folder
              <input className="sr-only" type="file" multiple disabled={busy} ref={(el) => { el?.setAttribute("webkitdirectory", ""); }} onChange={(e) => { if (e.target.files?.length) addFiles(e.target.files); e.target.value = ""; }} />
            </label>
            {files.length > 0 && <button className="btn ghost sm" disabled={busy} onClick={() => setFiles([])}>Clear</button>}
          </div>
        </div>
      </div>

      {problem && <p className="bulk-note bad" role="alert">{problem}</p>}
      {plan && <>
        {plan.ignoredColumns.length > 0 && <p className="bulk-note">Columns not used: {plan.ignoredColumns.join(", ")}</p>}
        {plan.unusedFiles.length > 0 && <p className="bulk-note">{plan.unusedFiles.length} photos match no product: {plan.unusedFiles.slice(0, 5).join(", ")}{plan.unusedFiles.length > 5 ? "…" : ""}</p>}
        <div className="table-wrap bulk-table">
          <table>
            <thead><tr><th>Line</th><th>Product</th><th>Price</th><th>Stock</th><th>Photos</th><th>Result</th></tr></thead>
            <tbody>
              {rows.map((p) => {
                const issues = isSkipped(p) ? ["Already in the catalogue"] : p.errors;
                return (
                  <tr key={p.line}>
                    <td>{p.line}</td>
                    <td><div className="product-cell"><Thumb src={p.image} /><div><strong>{p.label}</strong><small>{p.sku}</small></div></div></td>
                    <td>{p.values.price === undefined ? "—" : money(p.values.price)}</td>
                    <td>{p.values.stock ?? (p.existing ? "—" : 0)}</td>
                    <td>{(p.image ? 1 : 0) + (p.gallery?.length ?? 0)}</td>
                    <td>
                      {badge(p)}
                      {results[p.line]?.message && <small className="bad-text">{results[p.line].message}</small>}
                      {results[p.line]?.state !== "done" && issues.map((e, i) => <small key={i} className={isSkipped(p) ? "" : "bad-text"}>{e}</small>)}
                      {!isSkipped(p) && p.warnings.map((w) => <small key={w} className="warn-text">{w}</small>)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <footer className="bulk-foot">
          {busy
            ? <progress max={ready.length + done.length} value={done.length} aria-label="Upload progress" />
            : <Switch label="Update products that already exist" checked={updateExisting} onChange={setUpdateExisting} />}
          <span role="status">{done.length > 0 && `${done.length} saved · `}{ready.length} ready · {bad.length} to fix · {skipped.length} skipped</span>
          <button className="btn primary" disabled={busy || !ready.length} onClick={run}><Upload size={16} />{busy ? "Uploading…" : failed.length ? `Try ${ready.length} again` : `Upload ${ready.length} products`}</button>
        </footer>
      </>}
    </section>
  );
}
