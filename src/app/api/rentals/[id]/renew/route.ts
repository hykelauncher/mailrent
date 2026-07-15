import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { startCheckout } from "@/lib/payments/checkout";

const schema = z.object({ provider: z.enum(["stripe", "nowpayments"]) });

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { id } = await params;
  const body = schema.safeParse(await req.json());
  if (!body.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const rental = await db.rental.findUnique({ where: { id }, include: { plan: true } });
  if (!rental || rental.userId !== user.id) {
    return NextResponse.json({ error: "Rental not found." }, { status: 404 });
  }
  if (!["ACTIVE", "SUSPENDED"].includes(rental.status)) {
    return NextResponse.json({ error: "This rental can't be renewed." }, { status: 400 });
  }

  const appUrl = process.env.APP_URL ?? req.nextUrl.origin;
  const { redirectUrl } = await startCheckout({
    rental,
    plan: rental.plan,
    userId: user.id,
    kind: "RENEWAL",
    provider: body.data.provider,
    appUrl,
    successUrl: `${appUrl}/dashboard?rental=${rental.id}`,
    cancelUrl: `${appUrl}/dashboard?rental=${rental.id}&cancelled=1`,
  });

  return NextResponse.json({ redirectUrl });
}
