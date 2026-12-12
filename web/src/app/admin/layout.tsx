import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AdminShell } from "@/components/admin/AdminShell";

// Applies to every page under /admin.
export const metadata: Metadata = { robots: { index: false } };

// Administrator access is enforced by the API on each request; other accounts see the forbidden state.
export default function AdminLayout({ children }: { children: ReactNode }) {
  return <AdminShell>{children}</AdminShell>;
}
