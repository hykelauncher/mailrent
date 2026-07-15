import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { formatCents } from "@/lib/pricing";
import { CheckoutForm } from "@/components/checkout-form";

export default async function CheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ planId: string }>;
  searchParams: Promise<{ domain?: string; cancelled?: string }>;
}) {
  const { planId } = await params;
  const { domain: domainId, cancelled } = await searchParams;

  const plan = await db.plan.findUnique({ where: { id: planId } });
  if (!plan) notFound();

  const domain = domainId
    ? await db.domain.findUnique({ where: { id: domainId } })
    : await db.domain.findFirst({ where: { type: plan.domainType, isEnabled: true } });
  if (!domain) notFound();

  return (
    <div className="mx-auto max-w-md space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{plan.name}</h1>
        <p className="text-[var(--muted)]">
          {plan.durationDays} days &middot; {formatCents(plan.priceCents, plan.currency)}
        </p>
      </div>
      {cancelled && (
        <p className="rounded border border-yellow-700 bg-yellow-950/40 px-3 py-2 text-sm text-yellow-300">
          Checkout was cancelled. You can try again below.
        </p>
      )}
      <CheckoutForm domainId={domain.id} planId={plan.id} domainName={domain.name} />
    </div>
  );
}
