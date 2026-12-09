import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { OwnerError, ownerRoute } from "@/lib/owner-http";
import { amountInCents } from "@/lib/payment-policy";
import { readCashFeeTotals } from "@/lib/rider-cash-fees";

import { pauseBeforeRiderFeeCredit } from "@/lib/rider-fee-offer-pause";

function riderIdFrom(req: Request) {
  const id = new URL(req.url).searchParams.get("riderId");
  if (!id || id.length > 100) throw new OwnerError("Choose a rider.");
  return id;
}

export const POST = ownerRoute(async (req, owner) => {
  const riderId = riderIdFrom(req);
  const body = await req.json().catch(() => null);
  const cents = amountInCents(body?.amount);
  const reference = typeof body?.reference === "string" ? body.reference.trim().toUpperCase() : "";
  if (cents === null || !reference || reference.length > 100) {
    throw new OwnerError("Enter the amount received and a receipt or transfer reference.");
  }

  const created = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"rider-fees:" + riderId}, 0))::text`;
    if (!await tx.user.findFirst({ where: { id: riderId, role: "RIDER" }, select: { id: true } })) {
      throw new OwnerError("Rider unavailable.", 404);
    }
    const existing = await tx.riderFeeRemittance.findUnique({ where: { riderId_reference: { riderId, reference } } });
    if (existing) {
      if (amountInCents(existing.amount.toString()) === cents) return false;
      throw new OwnerError("That reference is already recorded with a different amount.", 409);
    }

    const { feeCents } = await readCashFeeTotals(tx, riderId);
    const ledger = await tx.riderFeeRemittance.aggregate({ where: { riderId }, _sum: { amount: true } });
    const outstanding = feeCents - Math.round(Number(ledger._sum.amount ?? 0) * 100);
    if (cents > outstanding) throw new OwnerError("The amount exceeds the outstanding fees. Refresh and check the balance.", 409);

    await pauseBeforeRiderFeeCredit(tx, riderId, "actual");
    const row = await tx.riderFeeRemittance.create({
      data: { riderId, amount: cents / 100, reference, recordedBy: owner.id },
    });
    await tx.ownerAudit.create({
      data: { actorId: owner.id, actorName: owner.name, action: "RIDER_FEE_REMITTANCE_RECORDED", entityId: riderId, details: { entryId: row.id, amount: cents / 100, reference } },
    });
    return true;
  });
  return NextResponse.json({ message: created ? "Remittance recorded." : "This remittance is already recorded." }, { status: created ? 201 : 200 });
});

export const PATCH = ownerRoute(async (req, owner) => {
  const riderId = riderIdFrom(req);
  const entryId = new URL(req.url).searchParams.get("entry");
  const body = await req.json().catch(() => null);
  const reason = typeof body?.reason === "string" ? body.reason.trim() : "";
  if (body?.action !== "reverse" || !entryId || entryId.length > 100 || !reason || reason.length > 500) {
    throw new OwnerError("Choose a remittance and enter a reason of up to 500 characters.");
  }
  const created = await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"rider-fees:" + riderId}, 0))::text`;
    const entry = await tx.riderFeeRemittance.findFirst({
      where: { id: entryId, riderId, reversesId: null },
      include: { reversedBy: { select: { id: true } } },
    });
    if (!entry) throw new OwnerError("Remittance unavailable.", 404);
    if (entry.reversedBy) return false;
    const correction = await tx.riderFeeRemittance.create({
      data: { riderId, amount: entry.amount.negated(), reversesId: entry.id, reason, recordedBy: owner.id },
    });
    await tx.ownerAudit.create({
      data: { actorId: owner.id, actorName: owner.name, action: "RIDER_FEE_REMITTANCE_REVERSED", entityId: riderId, details: { entryId, correctionId: correction.id, amount: Number(entry.amount), reason } },
    });
    return true;
  });
  return NextResponse.json({ message: created ? "Reversal recorded." : "This remittance is already reversed." });
});
