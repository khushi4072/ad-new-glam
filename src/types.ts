// Row types for the shared Supabase schema (supabase/schema.sql).
// Field names match the storefront, so both apps read the same shapes.

export type PageKey = "dashboard" | "products" | "categories" | "coupons" | "orders" | "payments" | "customers";

export type Profile = {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  avatar_url: string | null;
  role: "admin" | "customer";
  created_at: string;
};

export type Category = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  image: string | null;
  sort_order: number;
  created_at: string;
};

export const SHAPES = ["drop", "jar", "tube", "perf", "lip"] as const;
export type Shape = (typeof SHAPES)[number];

export type Product = {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  category_id: string | null;
  origin: string | null;
  price: number;
  price_was: number | null;
  rating: number;
  shape: Shape | null;
  color: string | null;
  image: string | null;
  gallery: string[];
  stock: number;
  status: "active" | "draft";
  featured: boolean;
  sku: string;
  hsn_code: string | null;
  gst_rate: number;
  barcode: string | null;
  weight_grams: number | null;
  created_at: string;
};

export const GST_RATES = [0, 0.25, 3, 5, 18, 40] as const;

export type Coupon = {
  id: string;
  code: string;
  discount_type: "percent" | "fixed";
  discount_value: number;
  min_order_amount: number;
  max_uses: number | null;
  used_count: number;
  starts_at: string | null;
  expires_at: string | null;
  active: boolean;
  created_at: string;
};

// The fulfilment path, in order. "cancelled" can happen before delivery.
export const ORDER_FLOW = ["pending", "processing", "shipped", "delivered"] as const;
export const ORDER_STATUSES = [...ORDER_FLOW, "cancelled"] as const;
// "completed" is the old final step: still valid on older orders, never set now.
export type OrderStatus = (typeof ORDER_STATUSES)[number] | "completed";

export type Address = { name?: string; line1?: string; line2?: string; city?: string; state?: string; pincode?: string; phone?: string };

export type Order = {
  id: string;
  number: number;
  user_id: string;
  subtotal: number;
  discount: number;
  shipping: number;
  amount: number;
  status: OrderStatus;
  coupon_code: string | null;
  payment_method: string | null;
  payment_reference: string | null;
  shipping_address: Address | null;
  courier: string | null;
  tracking_number: string | null;
  tracking_url: string | null;
  delhivery_waybill: string | null; // set only when booked through the Delhivery API
  courier_status: string | null;
  courier_status_at: string | null;
  shipped_at: string | null;
  delivered_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  created_at: string;
  profiles?: Pick<Profile, "full_name" | "email"> | null;
};

export type OrderItem = {
  id: string;
  order_id: string;
  product_id: string | null;
  name: string;
  image: string | null;
  price: number;
  quantity: number;
  sku: string | null;
  hsn_code: string | null;
  gst_rate: number | null;
};

export type OrderEvent = {
  id: string;
  order_id: string;
  status: OrderStatus;
  note: string | null;
  created_by: string | null;
  created_at: string;
};

export const PAYMENT_STATUSES = ["pending", "succeeded", "failed", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export type Payment = {
  id: string;
  order_id: string;
  user_id: string;
  amount: number;
  status: PaymentStatus;
  method: string;
  provider_reference: string | null;
  created_at: string;
  orders?: Pick<Order, "number"> | null;
};
