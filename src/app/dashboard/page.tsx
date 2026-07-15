import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { RentalCard } from "@/components/rental-card";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const rentals = await db.rental.findMany({
    where: { userId: user.id, status: { not: "PENDING_PAYMENT" } },
    orderBy: { createdAt: "desc" },
  });

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Your mailboxes</h1>
      {rentals.length === 0 ? (
        <p className="text-[var(--muted)]">
          Nothing here yet. <a href="/" className="text-[var(--accent)] underline">Browse available addresses</a>.
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {rentals.map((r) => (
            <RentalCard
              key={r.id}
              rental={{
                id: r.id,
                fullAddress: r.fullAddress,
                status: r.status,
                expiresAt: r.expiresAt?.toISOString() ?? null,
                hasCredentialReveal: !!r.credentialReveal,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
