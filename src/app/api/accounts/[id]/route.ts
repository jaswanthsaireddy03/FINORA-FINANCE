import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { serializeAccount } from "@/lib/serialize";
import { ACCOUNT_TYPES, ACCOUNT_PURPOSES, computeBalances } from "@/lib/accounts";
import { round2, dateKey, monthLabel, monthRange, monthKey, addMonths } from "@/lib/format";
import type { AccountMovement } from "@/lib/types";

export const dynamic = "force-dynamic";

const updateSchema = z.object({
  name: z.string().trim().min(1, "Account name is required").max(60),
  bankName: z.string().trim().max(60).optional(),
  type: z.enum(ACCOUNT_TYPES),
  last4: z.string().regex(/^\d{0,4}$/, "Last 4 digits only").optional().nullable(),
  openingBalance: z.number().finite().min(-999_999_999).max(999_999_999),
  purpose: z.enum(ACCOUNT_PURPOSES),
  minBalance: z.number().min(0).max(999_999_999).optional().nullable(),
  allowOverdraft: z.boolean().optional(),
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
});

// GET /api/accounts/[id] — account detail: derived balance, credits/debits,
// recent movements (merged ledger view) and a monthly flow series.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  const account = await db.bankAccount.findFirst({ where: { id, userId: auth.user.id } });
  if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });

  const [transfers, savingsTxs, txs] = await Promise.all([
    db.accountTransfer.findMany({
      where: { userId: auth.user.id, OR: [{ fromAccountId: id }, { toAccountId: id }] },
      include: { from: true, to: true },
      orderBy: { date: "desc" },
      take: 100,
    }),
    db.savingsTransaction.findMany({
      where: { userId: auth.user.id, OR: [{ accountId: id }, { counterAccountId: id }] },
      include: { account: true, counter: true },
      orderBy: { date: "desc" },
      take: 100,
    }),
    db.transaction.findMany({
      where: { userId: auth.user.id, accountId: id },
      include: { category: true },
      orderBy: { date: "desc" },
      take: 100,
    }),
  ]);

  // Derived balance needs ALL movements (not just the recent slice above).
  const [allAccounts, allTransfers, allSavings, allTxs] = await Promise.all([
    db.bankAccount.findMany({ where: { userId: auth.user.id } }),
    db.accountTransfer.findMany({ where: { userId: auth.user.id }, select: { id: true, fromAccountId: true, toAccountId: true, amount: true, date: true, status: true } }),
    db.savingsTransaction.findMany({ where: { userId: auth.user.id }, select: { id: true, accountId: true, counterAccountId: true, type: true, amount: true, date: true } }),
    db.transaction.findMany({ where: { userId: auth.user.id, accountId: { not: null } }, select: { id: true, accountId: true, type: true, amount: true, date: true } }),
  ]);
  const balances = computeBalances({ accounts: allAccounts, transfers: allTransfers, savingsTxs: allSavings, txs: allTxs });
  const computed = balances.get(id)!;

  // Merged recent movements, newest first, signed from this account's view.
  const movements: AccountMovement[] = [];
  for (const t of transfers) {
    const isFrom = t.fromAccountId === id;
    movements.push({
      id: `tr-${t.id}`,
      kind: isFrom ? "TRANSFER_OUT" : "TRANSFER_IN",
      date: t.date.toISOString(),
      description: t.description,
      amount: isFrom ? -t.amount : t.amount,
      counterName: isFrom ? t.to.name : t.from.name,
    });
  }
  for (const s of savingsTxs) {
    const isPrimary = s.accountId === id;
    const credit = s.type === "DEPOSIT";
    movements.push({
      id: `sv-${s.id}`,
      kind: isPrimary ? (credit ? "SAVINGS_IN" : "SAVINGS_OUT") : credit ? "SAVINGS_OUT" : "SAVINGS_IN",
      date: s.date.toISOString(),
      description: s.description,
      amount: isPrimary ? (credit ? s.amount : -s.amount) : credit ? -s.amount : s.amount,
      counterName: isPrimary ? (s.counter?.name ?? null) : s.account.name,
    });
  }
  for (const t of txs) {
    movements.push({
      id: `tx-${t.id}`,
      kind: t.type === "INCOME" ? "INCOME" : "EXPENSE",
      date: t.date.toISOString(),
      description: t.description,
      amount: t.type === "INCOME" ? t.amount : -t.amount,
      counterName: t.category.name,
    });
  }
  movements.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

  // Monthly credits/debits series for the last 6 months (inclusive of current).
  const monthly: { month: string; label: string; credits: number; debits: number; net: number }[] = [];
  const currentMonth = monthKey(new Date());
  const months = Array.from({ length: 6 }, (_, i) => addMonths(currentMonth, i - 5));
  for (const key of months) {
    const { from, to } = monthRange(key);
    let credits = 0;
    let debits = 0;
    for (const t of transfers) {
      if (t.status !== "COMPLETED" || t.date < from || t.date > to) continue;
      if (t.fromAccountId === id) debits = round2(debits + t.amount);
      if (t.toAccountId === id) credits = round2(credits + t.amount);
    }
    for (const s of savingsTxs) {
      if (s.date < from || s.date > to) continue;
      const deposit = s.type === "DEPOSIT";
      if (s.accountId === id) {
        if (deposit) credits = round2(credits + s.amount);
        else debits = round2(debits + s.amount);
      } else if (s.counterAccountId === id) {
        if (deposit) debits = round2(debits + s.amount);
        else credits = round2(credits + s.amount);
      }
    }
    for (const t of txs) {
      if (t.date < from || t.date > to) continue;
      if (t.type === "INCOME") credits = round2(credits + t.amount);
      else debits = round2(debits + t.amount);
    }
    monthly.push({ month: key, label: monthLabel(key), credits, debits, net: round2(credits - debits) });
  }
  const base = serializeAccount(account, computed);
  return NextResponse.json(
    { ...base, movements: movements.slice(0, 30), monthly },
    { headers: { "Cache-Control": "no-store" } }
  );
}

// PUT /api/accounts/[id] — edit account details (balances recalculate because
// they are derived from movements + the updated opening balance).
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  try {
    const account = await db.bankAccount.findFirst({ where: { id, userId: auth.user.id } });
    if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });

    const parsed = updateSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;

    const sameName = await db.bankAccount.findMany({
      where: { userId: auth.user.id, NOT: { id } },
      select: { name: true },
    });
    if (sameName.some((a) => a.name.toLowerCase() === d.name.toLowerCase())) {
      return NextResponse.json({ error: "You already have another account with this name." }, { status: 409 });
    }

    const updated = await db.bankAccount.update({
      where: { id },
      data: {
        name: d.name,
        bankName: d.bankName ?? "",
        type: d.type,
        last4: d.last4 || null,
        openingBalance: round2(d.openingBalance),
        purpose: d.purpose,
        minBalance: d.minBalance != null ? round2(d.minBalance) : null,
        allowOverdraft: d.allowOverdraft ?? false,
        status: d.status ?? account.status,
      },
    });

    const [accounts, transfers, savingsTxs, txs] = await Promise.all([
      db.bankAccount.findMany({ where: { userId: auth.user.id } }),
      db.accountTransfer.findMany({ where: { userId: auth.user.id }, select: { id: true, fromAccountId: true, toAccountId: true, amount: true, date: true, status: true } }),
      db.savingsTransaction.findMany({ where: { userId: auth.user.id }, select: { id: true, accountId: true, counterAccountId: true, type: true, amount: true, date: true } }),
      db.transaction.findMany({ where: { userId: auth.user.id, accountId: { not: null } }, select: { id: true, accountId: true, type: true, amount: true, date: true } }),
    ]);
    const balances = computeBalances({ accounts, transfers, savingsTxs, txs });
    return NextResponse.json(serializeAccount(updated, balances.get(id)));
  } catch (err) {
    console.error("account update error", err);
    return NextResponse.json({ error: "Could not update the account." }, { status: 500 });
  }
}

// DELETE /api/accounts/[id] — hard delete ONLY when no financial records
// reference it; otherwise 409 so transaction history is never destroyed.
// Accounts with history are deactivated instead.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  const account = await db.bankAccount.findFirst({ where: { id, userId: auth.user.id } });
  if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });

  const [txCount, svCount, svCounterCount, trFromCount, trToCount, billCount, goalCount, recurringCount] = await Promise.all([
    db.transaction.count({ where: { accountId: id } }),
    db.savingsTransaction.count({ where: { accountId: id } }),
    db.savingsTransaction.count({ where: { counterAccountId: id } }),
    db.accountTransfer.count({ where: { fromAccountId: id } }),
    db.accountTransfer.count({ where: { toAccountId: id } }),
    db.recurringBill.count({ where: { accountId: id } }),
    db.goal.count({ where: { accountId: id } }),
    db.recurring.count({ where: { OR: [{ accountId: id }, { toAccountId: id }] } }),
  ]);
  const referenced =
    txCount + svCount + svCounterCount + trFromCount + trToCount + billCount + goalCount + recurringCount;

  if (referenced > 0) {
    return NextResponse.json(
      {
        error: `This account has ${referenced} linked record${referenced === 1 ? "" : "s"} (transactions, recurring transactions, savings entries, transfers, bills or goals). Deleting it would destroy financial history — deactivate it instead.`,
        referenced,
        suggestion: "DEACTIVATE",
      },
      { status: 409 }
    );
  }

  await db.bankAccount.delete({ where: { id } });
  return NextResponse.json({ id, deleted: true });
}
