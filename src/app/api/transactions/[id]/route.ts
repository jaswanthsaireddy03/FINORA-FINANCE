import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { serializeTransaction } from "@/lib/serialize";
import { checkBudgetNotifications } from "@/lib/seed";
import { computeBalances, isSavingsAccount, loadMovements, validateDebit } from "@/lib/accounts";
import { monthKey, round2 } from "@/lib/format";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const updateSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"]).optional(),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999).optional(),
  description: z.string().trim().min(1, "Description is required").max(120).optional(),
  notes: z.string().max(500).nullable().optional(),
  date: z.string().regex(DATE_RE, "Invalid date").optional(),
  categoryId: z.string().optional(),
  accountId: z.string().nullable().optional(),
});

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await ctx.params;
  const tx = await db.transaction.findFirst({ where: { id, userId: auth.user.id }, include: { category: true, account: true } });
  if (!tx) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
  return NextResponse.json(serializeTransaction(tx));
}

export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await ctx.params;

  try {
    const existing = await db.transaction.findFirst({ where: { id, userId: auth.user.id } });
    if (!existing) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });

    const parsed = updateSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const data = parsed.data;
    const newType = data.type ?? existing.type;
    const newCategoryId = data.categoryId ?? existing.categoryId;

    const category = await db.category.findFirst({
      where: { id: newCategoryId, userId: auth.user.id, type: newType },
    });
    if (!category) {
      return NextResponse.json({ error: "Invalid category for this transaction type." }, { status: 400 });
    }

    // Account link update: validate ownership + activity.
    const newAccountId = data.accountId !== undefined ? (data.accountId || null) : existing.accountId;
    if (newAccountId) {
      const account = await db.bankAccount.findFirst({ where: { id: newAccountId, userId: auth.user.id } });
      if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });
    }

    // Overdraft validation for expenses paid from an account — the check
    // excludes this transaction's own current effect (adjust) so editing
    // stays fair. Balances recalculate automatically because they are derived.
    // SAVINGS-SOURCE RULE: a savings-marked source account is CREDITED by the
    // expense (savings grows), so the debit rule never applies to it.
    const newAmount = data.amount ?? existing.amount;
    if (newAccountId && newType === "EXPENSE") {
      const account = await db.bankAccount.findFirst({ where: { id: newAccountId, userId: auth.user.id } });
      if (account && account.status === "ACTIVE" && !isSavingsAccount(account)) {
        const rows = await loadMovements(auth.user.id);
        const balances = computeBalances(rows);
        const currentBalance = balances.get(account.id)?.balance ?? 0;
        const adjust = existing.accountId === account.id && existing.type === "EXPENSE" ? existing.amount : 0;
        const debitError = validateDebit(account, currentBalance, newAmount, adjust);
        if (debitError) return NextResponse.json({ error: debitError }, { status: 400 });
      }
    }

    const tx = await db.transaction.update({
      where: { id },
      data: {
        ...(data.type !== undefined ? { type: data.type } : {}),
        ...(data.amount !== undefined ? { amount: round2(data.amount) } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
        ...(data.date !== undefined ? { date: new Date(`${data.date}T00:00:00.000Z`) } : {}),
        categoryId: newCategoryId,
        accountId: newAccountId,
      },
      include: { category: true, account: true },
    });

    await checkBudgetNotifications(auth.user, monthKey(tx.date));
    await checkBudgetNotifications(auth.user, monthKey(existing.date));
    return NextResponse.json(serializeTransaction(tx));
  } catch (err) {
    console.error("transaction update error", err);
    return NextResponse.json({ error: "Could not update the transaction." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await ctx.params;

  try {
    const existing = await db.transaction.findFirst({ where: { id, userId: auth.user.id } });
    if (!existing) return NextResponse.json({ error: "Transaction not found." }, { status: 404 });
    await db.transaction.delete({ where: { id } });
    await checkBudgetNotifications(auth.user, monthKey(existing.date));
    return NextResponse.json({ id });
  } catch (err) {
    console.error("transaction delete error", err);
    return NextResponse.json({ error: "Could not delete the transaction." }, { status: 500 });
  }
}
