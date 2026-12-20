export const money = (value: number | null | undefined) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(value ?? 0));

export const date = (value: string | null | undefined, withTime = false) =>
  value
    ? new Date(value).toLocaleString("en-IN", withTime
        ? { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }
        : { day: "numeric", month: "short", year: "numeric" })
    : "—";

export const slugify = (value: string) =>
  value.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

export const discountOf = (price: number, was: number | null) =>
  was && was > price ? Math.round(100 - (price / was) * 100) : 0;

/** Same rule as the storefront's utils/img.ts: full URLs pass through, bare ids are Unsplash photos. */
export const imgUrl = (src: string | null | undefined, w = 160) => {
  if (!src) return "";
  if (src.startsWith("http")) {
    return src.includes("images.unsplash.com") ? `${src.split("?")[0]}?auto=format&fit=crop&w=${w}&q=70` : src;
  }
  return `https://images.unsplash.com/photo-${src}?auto=format&fit=crop&w=${w}&q=70`;
};

export const errorText = (e: unknown) =>
  e && typeof e === "object" && "message" in e ? String((e as { message: unknown }).message) : "Something went wrong";
