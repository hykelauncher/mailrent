import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { stripe } from "@/lib/payments/stripe";
import { activateNewRental, renewRental } from "@/lib/rentals";
import type Stripe from "stripe";

export async function POST(req: NextRequest) {
  const signature = req.headers.get("stripe-signature");
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!signature || !webhookSecret) {
    return NextResponse.json({ error: "Missing signature." }, { status: 400 });
  }

  const rawBody = await req.text();
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: `Invalid signature: ${message}` }, { status: 400 });
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const payment = await db.payment.findUnique({ where: { providerRef: session.id } });
    if (payment && payment.status !== "PAID") {
      await db.payment.update({ where: { id: payment.id }, data: { status: "PAID", rawPayload: session as unknown as object } });
      if (payment.rentalId) {
        if (payment.kind === "NEW") await activateNewRental(payment.rentalId);
        else await renewRental(payment.rentalId);
      }
    }
  }

  return NextResponse.json({ received: true });
}
