import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { verifyNowPaymentsSignature } from "@/lib/payments/nowpayments";
import { activateNewRental, renewRental } from "@/lib/rentals";

// VERIFY BEFORE PRODUCTION: exact field names / terminal status values against
// live NOWPayments IPN payloads. See the VERIFY block in lib/payments/nowpayments.ts.
const PAID_STATUSES = new Set(["finished", "confirmed"]);

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-nowpayments-sig");

  if (!verifyNowPaymentsSignature(rawBody, signature)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 400 });
  }

  const payload = JSON.parse(rawBody) as Record<string, unknown>;
  const status = String(payload.payment_status ?? "");
  const providerRef = String(payload.invoice_id ?? payload.payment_id ?? payload.id ?? "");

  if (!PAID_STATUSES.has(status) || !providerRef) {
    return NextResponse.json({ received: true, skipped: true });
  }

  const payment = await db.payment.findUnique({ where: { providerRef } });
  if (payment && payment.status !== "PAID") {
    await db.payment.update({ where: { id: payment.id }, data: { status: "PAID", rawPayload: payload as unknown as object } });
    if (payment.rentalId) {
      if (payment.kind === "NEW") await activateNewRental(payment.rentalId);
      else await renewRental(payment.rentalId);
    }
  }

  return NextResponse.json({ received: true });
}
