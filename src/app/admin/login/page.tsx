import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import AdminLoginForm from "@/components/admin/AdminLoginForm";
import { adminIdentity } from "@/lib/admin-auth";

export const metadata: Metadata = {
  title: "Admin sign in",
  robots: { index: false, follow: false },
};

async function AdminLoginGate() {
  if (await adminIdentity()) redirect("/admin");
  return <AdminLoginForm />;
}

export default function AdminLoginPage() {
  return (
    <Suspense
      fallback={
        <main className="grid min-h-screen place-items-center bg-pale-blush">
          <p className="text-sm text-dark-text/70">Checking your studio session…</p>
        </main>
      }
    >
      <AdminLoginGate />
    </Suspense>
  );
}
