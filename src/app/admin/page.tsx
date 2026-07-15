import { redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { formatCents } from "@/lib/pricing";

export default async function AdminHomePage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "ADMIN") redirect("/dashboard");

  const [revenue, activeRentals, domainCount] = await Promise.all([
    db.payment.aggregate({ where: { status: "PAID" }, _sum: { amountCents: true } }),
    db.rental.count({ where: { status: "ACTIVE" } }),
    db.domain.count(),
  ]);

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-semibold">Admin</h1>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-5">
          <p className="text-sm text-[var(--muted)]">Total revenue</p>
          <p className="mt-1 text-2xl font-semibold">{formatCents(revenue._sum.amountCents ?? 0)}</p>
        </div>
        <div className="card p-5">
          <p className="text-sm text-[var(--muted)]">Active rentals</p>
          <p className="mt-1 text-2xl font-semibold">{activeRentals}</p>
        </div>
        <div className="card p-5">
          <p className="text-sm text-[var(--muted)]">Domains</p>
          <p className="mt-1 text-2xl font-semibold">{domainCount}</p>
        </div>
      </div>
      <div className="flex gap-4 text-sm">
        <Link href="/admin/domains" className="text-[var(--accent)] underline">
          Manage domains
        </Link>
        <Link href="/admin/plans" className="text-[var(--accent)] underline">
          Manage plans
        </Link>
      </div>
    </div>
  );
}
