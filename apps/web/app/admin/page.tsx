import type { Metadata } from "next";
import { AdminStats } from "./AdminStats";

export const metadata: Metadata = { title: "Degen Descent · Admin", robots: { index: false, follow: false } };

export default function AdminPage() {
  return <AdminStats />;
}
