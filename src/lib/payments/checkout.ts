import { db } from "@/lib/db";
import type { Plan, Rental, PaymentKind } from "@prisma/client";
import { createStripeCheckoutSession } from "@/lib/payments/stripe";
import { createNowPaymentsInvoice } from "@/lib/payments/nowpayments";

export async function startCheckout(opts: {
  rental: Rental;
  plan: Plan;
  userId: string;
  kind: PaymentKind;
  provider: "stripe" | "nowpayments";
  appUrl: string;
  successUrl: string;
  cancelUrl: string;
}): Promise<{ redirectUrl: string | null }> {
  const description = `${opts.rental.fullAddress} - ${opts.plan.name}${opts.kind === "RENEWAL" ? " (renewal)" : ""}`;

  if (opts.provider === "stripe") {
    const session = await createStripeCheckoutSession({
      amountCents: opts.plan.priceCents,
      currency: opts.plan.currency,
      description,
      successUrl: opts.successUrl,
      cancelUrl: opts.cancelUrl,
      metadata: { rentalId: opts.rental.id, userId: opts.userId, kind: opts.kind },
    });
    await db.payment.create({
      data: {
        userId: opts.userId,
        rentalId: opts.rental.id,
        provider: "STRIPE",
        providerRef: session.id,
        kind: opts.kind,
        amountCents: opts.plan.priceCents,
        currency: opts.plan.currency,
      },
    });
    return { redirectUrl: session.url };
  }

  const invoice = await createNowPaymentsInvoice({
    amountCents: opts.plan.priceCents,
    currency: opts.plan.currency,
    orderId: `${opts.rental.id}:${opts.kind}:${Date.now()}`,
    description,
    ipnUrl: `${opts.appUrl}/api/webhooks/nowpayments`,
    successUrl: opts.successUrl,
    cancelUrl: opts.cancelUrl,
  });
  await db.payment.create({
    data: {
      userId: opts.userId,
      rentalId: opts.rental.id,
      provider: "NOWPAYMENTS",
      providerRef: String(invoice.id),
      kind: opts.kind,
      amountCents: opts.plan.priceCents,
      currency: opts.plan.currency,
    },
  });
  return { redirectUrl: invoice.invoice_url };
}
