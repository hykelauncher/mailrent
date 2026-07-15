import Link from "next/link";
import { db } from "@/lib/db";
import { formatCents } from "@/lib/pricing";
import type { Domain, Plan } from "@prisma/client";

type DomainWithPlans = Domain & { plans: Plan[] };

export default async function HomePage() {
  const domains = await db.domain.findMany({
    where: { isEnabled: true },
    include: { plans: { where: { isActive: true }, orderBy: { durationDays: "asc" } } },
    orderBy: { name: "asc" },
  });

  const disposable = domains.filter((d) => d.type === "DISPOSABLE");
  const professional = domains.filter((d) => d.type === "PROFESSIONAL");

  return (
    <div className="space-y-16">
      <section className="text-center">
        <h1 className="text-4xl font-bold tracking-tight">Rent a private mailbox.</h1>
        <p className="mt-3 text-[var(--muted)]">
          Disposable addresses for throwaway use, or professional mailboxes on premium domains —
          pay for a term, renew whenever you want.
        </p>
      </section>

      <DomainSection title="Disposable" domains={disposable} />
      <DomainSection title="Professional" domains={professional} />

      {domains.length === 0 && (
        <p className="text-center text-[var(--muted)]">
          No domains are live yet — an admin needs to add domains and plans.
        </p>
      )}
    </div>
  );
}

function DomainSection({ title, domains }: { title: string; domains: DomainWithPlans[] }) {
  if (domains.length === 0) return null;
  return (
    <section>
      <h2 className="mb-4 text-xl font-semibold">{title}</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {domains.map((domain) => (
          <div key={domain.id} className="card p-5">
            <h3 className="font-mono text-lg">{domain.name}</h3>
            <ul className="mt-3 space-y-2">
              {domain.plans.map((plan) => (
                <li key={plan.id} className="flex items-center justify-between text-sm">
                  <span className="text-[var(--muted)]">
                    {plan.name} &middot; {plan.durationDays}d
                  </span>
                  <Link
                    href={`/checkout/${plan.id}?domain=${domain.id}`}
                    className="rounded bg-[var(--accent)] px-2 py-1 font-medium text-white hover:opacity-90"
                  >
                    {formatCents(plan.priceCents, plan.currency)}
                  </Link>
                </li>
              ))}
              {domain.plans.length === 0 && (
                <li className="text-sm text-[var(--muted)]">No plans yet.</li>
              )}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
