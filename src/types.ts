export type Page = "Dashboard" | "Products" | "Categories" | "Coupons" | "Orders" | "Payments" | "Users";

export type Category = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  created_at: string;
};

export type Product = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  price: number;
  compare_at_price: number | null;
  image_url: string | null;
  category_id: string | null;
  stock: number;
  status: "active" | "draft";
  featured: boolean;
  created_at: string;
};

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
};

export type Order = {
  id: string;
  user_id: string;
  amount: number;
  status: "pending" | "processing" | "completed" | "cancelled";
  payment_method: string | null;
  payment_reference: string | null;
  created_at: string;
};

export type Payment = {
  id: string;
  order_id: string;
  user_id: string;
  amount: number;
  status: "pending" | "succeeded" | "failed" | "refunded";
  method: string;
  provider_reference: string | null;
  created_at: string;
};

export type Profile = {
  id: string;
  full_name: string | null;
  role: "admin" | "customer";
  created_at: string;
};
