import { useCallback, useEffect, useState } from "react";
import type { PageKey } from "../types";

// Hash routing: #/products?q=rose&status=draft
// No router library; refresh keeps the page, and filters are shareable links.
const PAGES: PageKey[] = ["dashboard", "products", "categories", "coupons", "orders", "payments", "customers"];

const parse = () => {
  const [path, qs = ""] = location.hash.replace(/^#\/?/, "").split("?");
  const page = (PAGES.includes(path as PageKey) ? path : "dashboard") as PageKey;
  return { page, params: new URLSearchParams(qs) };
};

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());
addEventListener("hashchange", notify);

function useHash() {
  const [state, setState] = useState(parse);
  useEffect(() => {
    const fn = () => setState(parse());
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, []);
  return state;
}

export function usePage() {
  const { page } = useHash();
  const navigate = useCallback((next: PageKey, params?: Record<string, string>) => {
    const qs = params ? new URLSearchParams(params).toString() : "";
    location.hash = `/${next}${qs ? `?${qs}` : ""}`;
  }, []);
  return [page, navigate] as const;
}

/** A URL-synced value. replaceState keeps typing out of the back-button history. */
export function useParam(key: string, fallback = "") {
  const { page, params } = useHash();
  const value = params.get(key) ?? fallback;
  const set = useCallback((next: string) => {
    const p = parse().params;
    if (next && next !== fallback) p.set(key, next); else p.delete(key);
    const qs = p.toString();
    history.replaceState(null, "", `#/${page}${qs ? `?${qs}` : ""}`);
    notify();
  }, [key, fallback, page]);
  return [value, set] as const;
}
