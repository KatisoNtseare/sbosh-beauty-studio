import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import AdminPanel from "@/components/admin/AdminPanel";
import { adminIdentity } from "@/lib/admin-auth";

export const metadata: Metadata = { title: "Studio admin", robots: { index: false, follow: false } };

async function ProtectedAdminPanel() {
  const admin = await adminIdentity();
  if (!admin) redirect("/admin/login");

  return <AdminPanel adminName={admin.name} />;
}

export default function AdminPage() {
  return (
    <Suspense
      fallback={
        <main className="grid min-h-screen place-items-center bg-pale-blush">
          <p className="text-sm text-dark-text/70">Checking your studio session…</p>
        </main>
      }
    >
      <ProtectedAdminPanel />
    </Suspense>
  );
}
