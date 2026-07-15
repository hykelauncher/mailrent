import { db } from "@/lib/db";
import { createMailbox, generateMailboxPassword, resetMailboxPassword, setMailboxEnabled, deleteMailbox } from "@/lib/stalwart";
import { encryptSecret } from "@/lib/crypto";

const SUSPEND_GRACE_DAYS = 7;

export class RentalError extends Error {}

export async function createPendingRental(opts: { userId: string; domainId: string; planId: string; localPart: string }) {
  const localPart = opts.localPart.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,62}$/.test(localPart)) {
    throw new RentalError("Invalid mailbox name. Use lowercase letters, numbers, dots, dashes or underscores.");
  }

  const [domain, plan] = await Promise.all([
    db.domain.findUniqueOrThrow({ where: { id: opts.domainId } }),
    db.plan.findUniqueOrThrow({ where: { id: opts.planId } }),
  ]);

  if (!domain.isEnabled) throw new RentalError("This domain is not currently available.");
  if (plan.domainType !== domain.type) throw new RentalError("This plan does not apply to the selected domain.");

  const fullAddress = `${localPart}@${domain.name}`;
  const existing = await db.rental.findFirst({
    where: {
      fullAddress,
      status: { in: ["PENDING_PAYMENT", "ACTIVE", "SUSPENDED"] },
    },
  });
  if (existing) throw new RentalError("That mailbox address is already taken.");

  return db.rental.create({
    data: {
      userId: opts.userId,
      domainId: domain.id,
      planId: plan.id,
      localPart,
      fullAddress,
      status: "PENDING_PAYMENT",
    },
  });
}

export async function activateNewRental(rentalId: string) {
  const rental = await db.rental.findUniqueOrThrow({
    where: { id: rentalId },
    include: { domain: true, plan: true },
  });
  if (rental.status === "ACTIVE") return rental; // already activated (idempotent webhook retry)

  const password = generateMailboxPassword();
  const mailbox = await createMailbox({
    domain: rental.domain.name,
    localPart: rental.localPart,
    password,
    quotaMB: rental.plan.quotaMB,
  });

  const now = new Date();
  const expiresAt = new Date(now.getTime() + rental.plan.durationDays * 24 * 60 * 60 * 1000);

  return db.rental.update({
    where: { id: rental.id },
    data: {
      status: "ACTIVE",
      startsAt: now,
      expiresAt,
      stalwartAccountId: mailbox.id,
      credentialReveal: encryptSecret(password),
    },
  });
}

export async function renewRental(rentalId: string) {
  const rental = await db.rental.findUniqueOrThrow({ where: { id: rentalId }, include: { plan: true } });

  if (rental.status === "SUSPENDED" && rental.stalwartAccountId) {
    await setMailboxEnabled(rental.stalwartAccountId, true);
  }

  const base = rental.expiresAt && rental.expiresAt > new Date() ? rental.expiresAt : new Date();
  const expiresAt = new Date(base.getTime() + rental.plan.durationDays * 24 * 60 * 60 * 1000);

  return db.rental.update({
    where: { id: rental.id },
    data: { status: "ACTIVE", expiresAt, suspendedAt: null },
  });
}

export async function resetRentalPassword(rentalId: string) {
  const rental = await db.rental.findUniqueOrThrow({ where: { id: rentalId } });
  if (!rental.stalwartAccountId) throw new RentalError("Mailbox is not provisioned yet.");
  const password = generateMailboxPassword();
  await resetMailboxPassword(rental.stalwartAccountId, password);
  return db.rental.update({
    where: { id: rental.id },
    data: { credentialReveal: encryptSecret(password) },
  });
}

/** Suspends mailboxes past expiry, and hard-deletes ones past the grace period. Intended for the cron worker. */
export async function sweepExpiredRentals() {
  const now = new Date();

  const toSuspend = await db.rental.findMany({
    where: { status: "ACTIVE", expiresAt: { lt: now } },
  });
  for (const rental of toSuspend) {
    if (rental.stalwartAccountId) {
      await setMailboxEnabled(rental.stalwartAccountId, false);
    }
    await db.rental.update({
      where: { id: rental.id },
      data: { status: "SUSPENDED", suspendedAt: now },
    });
  }

  const graceCutoff = new Date(now.getTime() - SUSPEND_GRACE_DAYS * 24 * 60 * 60 * 1000);
  const toDelete = await db.rental.findMany({
    where: { status: "SUSPENDED", suspendedAt: { lt: graceCutoff } },
  });
  for (const rental of toDelete) {
    if (rental.stalwartAccountId) {
      await deleteMailbox(rental.stalwartAccountId);
    }
    await db.rental.update({
      where: { id: rental.id },
      data: { status: "EXPIRED", stalwartAccountId: null },
    });
  }

  return { suspended: toSuspend.length, deleted: toDelete.length };
}
