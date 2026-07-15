import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";

// One-time reveal: returns the mailbox password exactly once, then wipes it from the DB.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser().catch(() => null);
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const { id } = await params;
  const rental = await db.rental.findUnique({ where: { id } });
  if (!rental || rental.userId !== user.id) {
    return NextResponse.json({ error: "Rental not found." }, { status: 404 });
  }
  if (!rental.credentialReveal) {
    return NextResponse.json({ error: "No password available. Use reset password instead." }, { status: 410 });
  }

  const password = decryptSecret(rental.credentialReveal);
  await db.rental.update({ where: { id }, data: { credentialReveal: null } });

  return NextResponse.json({ email: rental.fullAddress, password });
}
