import { supabase } from "./supabase";

type Calls = {
  book: { in: { order_id: string; weight: number }; out: { waybill: string; env: "staging" | "production" } };
  label: { in: { order_id: string }; out: { url: string } };
  cancel: { in: { order_id: string }; out: { ok: true } };
  sync: { in: { order_id: string }; out: { status: string } };
  pickup: { in: { date: string; time: string; packages: number }; out: { pickup_id: number | string } };
};

/** Calls supabase/functions/delhivery. Throws an Error with a message fit for a toast. */
export async function delhivery<A extends keyof Calls>(action: A, input: Calls[A]["in"]): Promise<Calls[A]["out"]> {
  const { data, error } = await supabase.functions.invoke("delhivery", { body: { action, ...input } });
  if (!error) return data;
  const res = (error as { context?: unknown }).context;
  const body = res instanceof Response ? await res.json().catch(() => null) : null;
  throw new Error(body?.error ?? "Can't reach the Delhivery function. Is it deployed in Supabase?");
}
