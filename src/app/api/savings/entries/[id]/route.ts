import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { serializeSavingsEntry } from "@/lib/serialize";
import { computeBalances, ensureSavingsCategoryId, linkedSavingsTxType, loadMovements, SAVINGS_ENTRY_TOKEN_PREFIX, syncLinkedSavingsTransaction, TX_OPTS, validateDebit } from "@/lib/accounts";
import { round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const updateSchema = z.object({
  accountId: z.string().min(1, "Select a savings account"),
  type: z.enum(["DEPOSIT", "WITHDRAWAL"]),
  amount: z.number().positive("Amount must be greater than zero").refine((v) => v <= 999_999_999, "Amount is too large"),
  date: z.string().regex(DATE_RE, "Select a date"),
  description: z.string().trim().min(1, "Description is required").max(120),
  notes: z.string().max(500).nullable().optional(),
  counterAccountId: z.string().nullable().optional(),
});

// PUT /api/savings/entries/[id] — edit an entry. Balances are derived, so the
// edit itself recalculates everything; debit validation excludes the entry's
// own previous effect via `adjust`.
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  try {
    const existing = await db.savingsTransaction.findFirst({ where: { id, userId: auth.user.id } });
    if (!existing) return NextResponse.json({ error: "Savings entry not found." }, { status: 404 });

    const parsed = updateSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;
    if (d.counterAccountId && d.counterAccountId === d.accountId) {
      return NextResponse.json({ error: "The source and savings account must be different." }, { status: 400 });
    }

    const ids = Array.from(new Set([d.accountId, d.counterAccountId, existing.accountId, existing.counterAccountId].filter(Boolean) as string[]));
    const accounts = await db.bankAccount.findMany({ where: { userId: auth.user.id, id: { in: ids } } });
    const account = accounts.find((a) => a.id === d.accountId);
    const counter = d.counterAccountId ? accounts.find((a) => a.id === d.counterAccountId) : undefined;
    if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });
    if (d.counterAccountId && !counter) return NextResponse.json({ error: "Counter account not found." }, { status: 404 });

    const rows = await loadMovements(auth.user.id);
    const balances = computeBalances(rows);

    if (d.type === "WITHDRAWAL") {
      // Withdrawal debits the savings account; exclude the old entry's effect.
      const adjust = existing.type === "WITHDRAWAL" && existing.accountId === d.accountId ? existing.amount : 0;
      const err = validateDebit(account, balances.get(account.id)?.balance ?? 0, d.amount, adjust);
      if (err) return NextResponse.json({ error: `Withdrawal blocked — ${err}` }, { status: 400 });
    } else if (counter) {
      // Internal deposit debits the counter account; exclude its old effect.
      const adjust = existing.type === "DEPOSIT" && existing.counterAccountId === d.counterAccountId ? existing.amount : 0;
      const err = validateDebit(counter, balances.get(counter.id)?.balance ?? 0, d.amount, adjust);
      if (err) return NextResponse.json({ error: `Deposit blocked — ${err}` }, { status: 400 });
    }

    const linkedTxType = linkedSavingsTxType(d.type, d.counterAccountId);
    const categoryId = linkedTxType
      ? await ensureSavingsCategoryId(auth.user.id, linkedTxType)
      : undefined;

    const entry = await db.$transaction(async (tx) => {
      const updated = await tx.savingsTransaction.update({
        where: { id },
        data: {
          accountId: d.accountId,
          type: d.type,
          amount: round2(d.amount),
          date: new Date(`${d.date}T00:00:00.000Z`),
          description: d.description,
          notes: d.notes || null,
          sourceType: d.counterAccountId ? "INTERNAL" : "EXTERNAL",
          counterAccountId: d.counterAccountId ?? null,
        },
        include: { account: true, counter: true },
      });

      await syncLinkedSavingsTransaction(tx, {
        userId: auth.user.id,
        entry: updated,
        accountName: updated.account.name,
        counterName: updated.counter?.name ?? null,
        categoryId,
      });

      return updated;
    }, TX_OPTS);

    return NextResponse.json(serializeSavingsEntry(entry));
  } catch (err) {
    console.error("savings entry update error", err);
    return NextResponse.json({ error: "Could not update the savings entry." }, { status: 500 });
  }
}

// DELETE /api/savings/entries/[id] — remove an entry; balances recalculate.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  const existing = await db.savingsTransaction.findFirst({ where: { id, userId: auth.user.id } });
  if (!existing) return NextResponse.json({ error: "Savings entry not found." }, { status: 404 });

  await db.$transaction(async (tx) => {
    await tx.transaction.deleteMany({
      where: { userId: auth.user.id, clientToken: `${SAVINGS_ENTRY_TOKEN_PREFIX}${id}` },
    });
    await tx.savingsTransaction.delete({ where: { id } });
  }, TX_OPTS);
  return NextResponse.json({ id, deleted: true });
}
