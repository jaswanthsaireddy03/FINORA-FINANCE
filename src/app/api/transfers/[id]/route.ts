import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { serializeTransfer } from "@/lib/serialize";
import { computeBalances, loadMovements, validateDebit } from "@/lib/accounts";
import { round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const updateSchema = z.object({
  fromAccountId: z.string().min(1),
  toAccountId: z.string().min(1),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999),
  date: z.string().regex(DATE_RE, "Select a date"),
  description: z.string().trim().min(1, "Description is required").max(120),
  notes: z.string().max(500).nullable().optional(),
});

// PUT /api/transfers/[id] — edit a transfer. Because balances are derived,
// the edit itself recalculates both account balances; validation excludes the
// transfer's own previous effect (adjust) so editing stays fair.
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  try {
    const existing = await db.accountTransfer.findFirst({ where: { id, userId: auth.user.id } });
    if (!existing) return NextResponse.json({ error: "Transfer not found." }, { status: 404 });

    const parsed = updateSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;
    if (d.fromAccountId === d.toAccountId) {
      return NextResponse.json({ error: "Source and destination accounts must be different." }, { status: 400 });
    }

    const accounts = await db.bankAccount.findMany({ where: { userId: auth.user.id, id: { in: [d.fromAccountId, d.toAccountId] } } });
    const from = accounts.find((a) => a.id === d.fromAccountId);
    const to = accounts.find((a) => a.id === d.toAccountId);
    if (!from || !to) return NextResponse.json({ error: "Account not found." }, { status: 404 });

    const rows = await loadMovements(auth.user.id);
    const balances = computeBalances(rows);
    // When editing, the transfer's old amount will be replaced — credit it back
    // to the (possibly old) source account so the check uses the true available
    // amount excluding this transfer's current effect.
    const oldFromBalance = (balances.get(d.fromAccountId)?.balance ?? 0) + (existing.fromAccountId === d.fromAccountId ? existing.amount : 0);
    const debitError = validateDebit(from, oldFromBalance, d.amount);
    if (debitError) return NextResponse.json({ error: debitError }, { status: 400 });

    const transfer = await db.accountTransfer.update({
      where: { id },
      data: {
        fromAccountId: d.fromAccountId,
        toAccountId: d.toAccountId,
        amount: round2(d.amount),
        date: new Date(`${d.date}T00:00:00.000Z`),
        description: d.description,
        notes: d.notes || null,
        status: "COMPLETED",
      },
      include: { from: true, to: true },
    });

    return NextResponse.json(serializeTransfer(transfer));
  } catch (err) {
    console.error("transfer update error", err);
    return NextResponse.json({ error: "Could not update the transfer." }, { status: 500 });
  }
}

// DELETE /api/transfers/[id] — CANCEL the transfer (soft delete): the row is
// kept for audit, its status flips to CANCELLED and balances recalculate to
// exclude it, effectively returning the money to the source account.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  const existing = await db.accountTransfer.findFirst({ where: { id, userId: auth.user.id } });
  if (!existing) return NextResponse.json({ error: "Transfer not found." }, { status: 404 });
  if (existing.status === "CANCELLED") {
    return NextResponse.json({ error: "This transfer is already cancelled." }, { status: 409 });
  }

  const transfer = await db.accountTransfer.update({ where: { id }, data: { status: "CANCELLED" }, include: { from: true, to: true } });
  return NextResponse.json(serializeTransfer(transfer));
}
