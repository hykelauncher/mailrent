import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { resetRentalPassword, RentalError } from "@/lib/rentals";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { id } = await params;
  const rental = await db.rental.findUnique({ where: { id } });
  if (!rental || rental.userId !== user.id) {
    return NextResponse.json({ error: "Rental not found." }, { status: 404 });
  }

  try {
    await resetRentalPassword(id);
  } catch (err) {
    if (err instanceof RentalError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }

  return NextResponse.json({ ok: true });
}
