import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { createPendingRental, RentalError } from "@/lib/rentals";
import { startCheckout } from "@/lib/payments/checkout";

const schema = z.object({
  domainId: z.string(),
  planId: z.string(),
  localPart: z.string().min(1).max(64),
  provider: z.enum(["stripe", "nowpayments"]),
});

export async function POST(req: NextRequest) {
  const user = await requireUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const body = schema.safeParse(await req.json());
  if (!body.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  let rental;
  try {
    rental = await createPendingRental({ userId: user.id, ...body.data });
  } catch (err) {
    if (err instanceof RentalError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    throw err;
  }

  const plan = await db.plan.findUniqueOrThrow({ where: { id: rental.planId } });
  const appUrl = process.env.APP_URL ?? req.nextUrl.origin;

  const { redirectUrl } = await startCheckout({
    rental,
    plan,
    userId: user.id,
    kind: "NEW",
    provider: body.data.provider,
    appUrl,
    successUrl: `${appUrl}/dashboard?rental=${rental.id}`,
    cancelUrl: `${appUrl}/checkout/${plan.id}?cancelled=1`,
  });

  return NextResponse.json({ redirectUrl });
}
