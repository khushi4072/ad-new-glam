import { slugify } from "./format";
import { SHAPES, type Category, type Product } from "../types";

// Bulk upload rules: CSV text + picked image files → one checked plan per row.
// Nothing here talks to Supabase; components/BulkUpload.tsx does the saving.

export const COLUMNS = [
  "sku", "name", "slug", "description", "category", "price", "price_was", "stock", "image", "gallery",
  "hsn_code", "gst_rate", "barcode", "weight_grams", "origin", "rating", "shape", "color", "status", "featured",
] as const;
type Column = (typeof COLUMNS)[number];

const ALIASES: Record<string, Column> = {
  title: "name", product_name: "name", category_slug: "category", selling_price: "price", mrp: "price_was",
  was: "price_was", was_price: "price_was", quantity: "stock", qty: "stock", image_url: "image", images: "gallery",
  hsn: "hsn_code", gst: "gst_rate", weight: "weight_grams", weight_g: "weight_grams", colour: "color",
};

export const TEMPLATE = "\uFEFF" + [
  COLUMNS.join(","),
  'GG-SAMPLE-SERUM,Sample Face Serum,,"Light, dewy daily serum.",skincare,1890,2290,50,serum.jpg,serum-2.jpg|serum-3.jpg,330499,18,,120,South Korea,4.8,drop,#c84d72,draft,no',
  "GG-SAMPLE-LIP,Sample Lipstick,,Satin finish.,makeup,990,,30,,,330410,18,,40,France,4.6,lip,#8d1d3d,draft,no",
].join("\r\n") + "\r\n";

export const MAX_IMAGE_MB = 5;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif", "image/gif"];

export type ExistingProduct = Pick<Product, "id" | "slug" | "sku" | "price" | "price_was">;
export type ProductValues = Partial<Omit<Product, "id" | "created_at" | "image" | "gallery">>;
export type ImageSource = File | string;
export type RowPlan = {
  line: number;
  label: string;
  sku: string;
  slug: string;
  existing?: ExistingProduct;
  values: ProductValues;
  image?: ImageSource;
  gallery?: ImageSource[];
  errors: string[];
  warnings: string[];
};

/** RFC 4180 CSV: quoted cells, "" escapes, line breaks inside quotes. Also accepts ; and tab. */
export function parseCsv(input: string): { line: number; cells: string[] }[] {
  const text = input.replace(/^\uFEFF/, "");
  const head = text.split(/\r?\n/, 1)[0];
  const sep = [",", ";", "\t"].reduce((best, s) => (head.split(s).length > head.split(best).length ? s : best), ",");
  const out: { line: number; cells: string[] }[] = [];
  let cells: string[] = [], cell = "", quoted = false, line = 1, start = 1;
  const endRow = () => {
    cells.push(cell);
    if (cells.some((c) => c.trim())) out.push({ line: start, cells });
    cells = []; cell = "";
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else { if (ch === "\n") line++; cell += ch; }
    } else if (ch === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (ch === sep) { cells.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      endRow(); line++; start = line;
    } else cell += ch;
  }
  if (quoted) throw new Error(`A quote (") opened in the row at line ${start} is never closed.`);
  endRow();
  return out;
}

const fileKey = (name: string) => name.split(/[\\/]/).pop()!.trim().toLowerCase();
const baseKey = (name: string) => slugify(fileKey(name).replace(/\.[^.]+$/, ""));
const hasImageExt = (name: string) => /\.(jpe?g|png|webp|avif|gif|heic|svg|bmp|tiff?)$/i.test(name);

export function planUpload(csv: string, files: File[], categories: Category[], existing: ExistingProduct[]) {
  const [header, ...body] = parseCsv(csv);
  if (!header) throw new Error("This file is empty.");

  const columns = header.cells.map((h) => {
    const key = h.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    return (COLUMNS as readonly string[]).includes(key) ? (key as Column) : ALIASES[key];
  });
  const repeated = columns.find((c, i) => c && columns.indexOf(c) !== i);
  if (repeated) throw new Error(`Two columns both mean “${repeated}”. Keep only one.`);
  if (!columns.includes("name") && !columns.includes("sku")) {
    throw new Error("The first row must be the column names, with at least “name” or “sku”. Download the template to see the format.");
  }
  if (!body.length) throw new Error("There are no products under the header row.");
  const ignoredColumns = header.cells.filter((h, i) => h.trim() && !columns[i]);

  const bySku = new Map(existing.map((p) => [p.sku.toUpperCase(), p]));
  const bySlug = new Map(existing.map((p) => [p.slug, p]));
  const byFile = new Map<string, File[]>();
  for (const f of files) byFile.set(fileKey(f.name), [...(byFile.get(fileKey(f.name)) ?? []), f]);
  const used = new Set<File>();

  const cellsOf = new Map<RowPlan, Partial<Record<Column, string>>>();
  const plans = body.map(({ line, cells }) => {
    const c: Partial<Record<Column, string>> = {};
    columns.forEach((col, i) => { const v = cells[i]?.trim(); if (col && v) c[col] = v; });
    const errors: string[] = [], warnings: string[] = [], values: ProductValues = {};

    const number = (col: Column, label: string, opts: { min?: number; max?: number; int?: boolean } = {}) => {
      if (!c[col]) return undefined;
      const text = c[col].replace(/[₹%,\s]/g, "");
      const n = Number(text);
      if (!text || !Number.isFinite(n) || n < (opts.min ?? 0) || n > (opts.max ?? Infinity) || (opts.int && !Number.isInteger(n))) {
        errors.push(`${label} “${c[col]}” is not valid`);
        return undefined;
      }
      return n;
    };

    const typedSlug = c.slug ? slugify(c.slug) : "";
    const newSlug = typedSlug || slugify(c.name ?? "");
    const typedSku = c.sku?.toUpperCase();
    const match = typedSku ? bySku.get(typedSku) : bySlug.get(newSlug) ?? bySku.get(`GG-${newSlug.toUpperCase()}`);
    const slug = match && !typedSlug ? match.slug : newSlug;
    const sku = typedSku ?? match?.sku ?? `GG-${newSlug.toUpperCase()}`;

    if (typedSku && !/^[A-Z0-9._-]{1,40}$/.test(typedSku)) errors.push("SKU can use letters, numbers, dot, dash and underscore (max 40)");
    if (!match) {
      if (!c.name) errors.push("Name is missing");
      else if (!slug) errors.push("Add a slug using English letters or numbers");
      if (!c.price) errors.push("Price is missing");
      if (!c.hsn_code) warnings.push("HSN missing");
    }
    const slugOwner = bySlug.get(slug);
    if (slugOwner && slugOwner.id !== match?.id) errors.push(`Slug “${slug}” is already used by ${slugOwner.sku}`);

    if (c.name) values.name = c.name;
    if (c.description) values.description = c.description;
    if (c.origin) values.origin = c.origin;
    if (!match || typedSlug) values.slug = slug;
    if (!match) values.sku = sku;

    const price = number("price", "Price");
    const was = number("price_was", "Was price");
    if (price !== undefined) values.price = price;
    if (was !== undefined) values.price_was = was || null;
    if (price !== undefined || was !== undefined) {
      const finalPrice = price ?? match?.price, finalWas = was ?? match?.price_was;
      if (finalWas && finalPrice !== undefined && finalWas <= finalPrice) errors.push("Was price must be higher than the price");
    }
    const stock = number("stock", "Stock", { int: true });
    if (stock !== undefined) values.stock = stock;
    const gst = number("gst_rate", "GST rate", { max: 40 });
    if (gst !== undefined) values.gst_rate = gst;
    const weight = number("weight_grams", "Weight", { min: 1, int: true });
    if (weight !== undefined) values.weight_grams = weight;
    const rating = number("rating", "Rating", { max: 5 });
    if (rating !== undefined) values.rating = rating;

    if (c.hsn_code) {
      if (/^\d{4}(\d{2}){0,2}$/.test(c.hsn_code)) values.hsn_code = c.hsn_code;
      else errors.push("HSN must be 4, 6 or 8 digits");
    }
    if (c.barcode) {
      if (/^\d{8,14}$/.test(c.barcode)) values.barcode = c.barcode;
      else errors.push(/e\+/i.test(c.barcode) ? "Excel shortened the barcode: format that column as Text and type it again" : "Barcode must be 8–14 digits");
    }
    if (c.category) {
      const wanted = c.category.toLowerCase();
      const cat = categories.find((x) => x.slug === wanted || x.name.toLowerCase() === wanted);
      if (cat) values.category_id = cat.id;
      else errors.push(`Category “${c.category}” does not exist`);
    }
    if (c.shape) {
      const shape = SHAPES.find((s) => s === c.shape!.toLowerCase());
      if (shape) values.shape = shape; else errors.push(`Shape must be one of ${SHAPES.join(", ")}`);
    }
    if (c.color) {
      if (/^#[0-9a-f]{6}$/i.test(c.color)) values.color = c.color; else errors.push("Colour must look like #c84d72");
    }
    if (c.status) {
      const s = c.status.toLowerCase();
      if (s === "active" || s === "live") values.status = "active";
      else if (s === "draft") values.status = "draft";
      else errors.push("Status must be live or draft");
    } else if (!match) values.status = "draft"; // nothing goes live by accident
    if (c.featured) {
      if (/^(yes|true|1|y)$/i.test(c.featured)) values.featured = true;
      else if (/^(no|false|0|n)$/i.test(c.featured)) values.featured = false;
      else errors.push("Featured must be yes or no");
    }

    const plan: RowPlan = { line, label: c.name ?? match?.slug ?? sku, sku, slug, existing: match, values, errors, warnings };
    cellsOf.set(plan, c);
    return plan;
  });

  // two rows for the same product would overwrite each other
  for (const key of ["sku", "slug"] as const) {
    const seen = new Map<string, number>();
    for (const p of plans) {
      if (!p[key]) continue;
      const first = seen.get(p[key]);
      if (first) p.errors.push(`Same ${key} as line ${first}`); else seen.set(p[key], p.line);
    }
  }

  // photos named in the sheet
  const take = (plan: RowPlan, f: File) => {
    used.add(f);
    if (!IMAGE_TYPES.includes(f.type)) plan.errors.push(`${f.name}: use JPG, PNG, WebP, AVIF or GIF`);
    else if (f.size > MAX_IMAGE_MB * 1024 * 1024) plan.errors.push(`${f.name} is over ${MAX_IMAGE_MB} MB`);
    return f;
  };
  const resolve = (plan: RowPlan, ref: string): ImageSource | undefined => {
    if (/^https:\/\//i.test(ref)) return ref;
    const found = byFile.get(fileKey(ref));
    if (found?.length === 1) return take(plan, found[0]);
    if (found) plan.errors.push(`${found.length} selected photos are called ${ref}`);
    else if (!hasImageExt(ref) && /^\d{10,}-[0-9a-f]+$/i.test(ref)) return ref; // bare Unsplash id
    else plan.errors.push(`Photo ${ref} is not selected`);
    return undefined;
  };
  for (const plan of plans) {
    const c = cellsOf.get(plan)!;
    if (c.image) plan.image = resolve(plan, c.image);
    if (c.gallery) {
      plan.gallery = c.gallery.split(/[|\n]/).map((s) => s.trim()).filter(Boolean)
        .map((ref) => resolve(plan, ref)).filter((x): x is ImageSource => x !== undefined);
    }
  }

  // other photos: matched by file name. <sku>.jpg = main, <sku>-2.jpg, <sku>-3.jpg = gallery
  const byName = new Map<string, RowPlan>();
  for (const p of plans) for (const k of [slugify(p.sku), p.slug]) if (k && !byName.has(k)) byName.set(k, p);
  const extra = new Map<RowPlan, File[]>();
  const leftovers = files.filter((f) => !used.has(f)).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  for (const f of leftovers) {
    const key = baseKey(f.name);
    const exact = byName.get(key);
    if (exact && !cellsOf.get(exact)!.image && !exact.image) { exact.image = take(exact, f); continue; }
    const numbered = exact ? undefined : byName.get(key.replace(/-\d+$/, ""));
    if (numbered && !cellsOf.get(numbered)!.gallery) extra.set(numbered, [...(extra.get(numbered) ?? []), take(numbered, f)]);
  }
  for (const [plan, list] of extra) {
    if (!plan.image && !cellsOf.get(plan)!.image && !plan.existing) plan.image = list.shift();
    if (list.length) plan.gallery = list;
  }
  for (const p of plans) if (!p.existing && !p.image && !cellsOf.get(p)!.image) p.warnings.push("No photo");

  return { plans, ignoredColumns, unusedFiles: files.filter((f) => !used.has(f)).map((f) => f.name) };
}
