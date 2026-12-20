import { Boxes, CreditCard, LayoutDashboard, Package, ShoppingBag, Tag, Users } from "lucide-react";
import type { PageKey } from "../types";

export const NAV: { key: PageKey; label: string; icon: typeof Package }[] = [
  { key: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { key: "products", label: "Products", icon: Package },
  { key: "categories", label: "Categories", icon: Boxes },
  { key: "coupons", label: "Coupons", icon: Tag },
  { key: "orders", label: "Orders", icon: ShoppingBag },
  { key: "payments", label: "Payments", icon: CreditCard },
  { key: "customers", label: "Customers", icon: Users },
];
