import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { serializeRecurring } from "@/lib/recurring-helpers";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const updateSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE", "TRANSFER"]).optional(),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999).optional(),
  description: z.string().trim().min(1, "Description is required").max(120).optional(),
  notes: z.string().max(500).nullable().optional(),
  categoryId: z.string().nullable().optional(),
  accountId: z.string().nullable().optional(),
  toAccountId: z.string().nullable().optional(),
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]).optional(),
  startDate: z.string().regex(DATE_RE).optional(),
  isActive: z.boolean().optional(),
});

export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await ctx.params;

  try {
    const recurring = await db.recurring.findFirst({ where: { id, userId: auth.user.id } });
    if (!recurring) return NextResponse.json({ error: "Recurring transaction not found." }, { status: 404 });

    const parsed = updateSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;
    const newType = d.type ?? recurring.type;
    const newCategoryId = d.categoryId !== undefined ? d.categoryId : recurring.categoryId;
    const newAccountId = d.accountId !== undefined ? d.accountId : recurring.accountId;
    const newToAccountId = d.toAccountId !== undefined ? d.toAccountId : recurring.toAccountId;

    if (newType === "TRANSFER") {
      if (!newAccountId || !newToAccountId) {
        return NextResponse.json({ error: "Select both source and destination accounts." }, { status: 400 });
      }
      if (newAccountId === newToAccountId) {
        return NextResponse.json({ error: "Source and destination accounts must be different." }, { status: 400 });
      }
      const accounts = await db.bankAccount.findMany({
        where: { userId: auth.user.id, id: { in: [newAccountId, newToAccountId] } },
      });
      const from = accounts.find((a) => a.id === newAccountId);
      const to = accounts.find((a) => a.id === newToAccountId);
      if (!from || !to) return NextResponse.json({ error: "Account not found." }, { status: 404 });
      if (newAccountId !== recurring.accountId && from.status !== "ACTIVE") {
        return NextResponse.json({ error: `The account ${from.name} is inactive.` }, { status: 400 });
      }
      if (newToAccountId !== recurring.toAccountId && to.status !== "ACTIVE") {
        return NextResponse.json({ error: `The account ${to.name} is inactive.` }, { status: 400 });
      }
    } else {
      if (!newCategoryId) {
        return NextResponse.json({ error: "Invalid category for this transaction type." }, { status: 400 });
      }
      const category = await db.category.findFirst({
        where: { id: newCategoryId, userId: auth.user.id, type: newType },
      });
      if (!category) {
        return NextResponse.json({ error: "Invalid category for this transaction type." }, { status: 400 });
      }

      if (d.accountId && d.accountId !== recurring.accountId) {
        const account = await db.bankAccount.findFirst({ where: { id: d.accountId, userId: auth.user.id } });
        if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });
        if (account.status !== "ACTIVE") {
          return NextResponse.json({ error: `The account ${account.name} is inactive.` }, { status: 400 });
        }
      }
    }

    const data: Record<string, unknown> = {
      ...(d.type !== undefined ? { type: d.type } : {}),
      ...(d.amount !== undefined ? { amount: d.amount } : {}),
      ...(d.description !== undefined ? { description: d.description } : {}),
      ...(d.notes !== undefined ? { notes: d.notes || null } : {}),
      ...(newType === "TRANSFER"
        ? { categoryId: null, toAccountId: newToAccountId }
        : {
            ...(d.categoryId !== undefined ? { categoryId: d.categoryId } : {}),
            toAccountId: null,
          }),
      ...(d.accountId !== undefined ? { accountId: d.accountId || null } : {}),
      ...(d.frequency !== undefined ? { frequency: d.frequency } : {}),
      ...(d.startDate !== undefined ? { startDate: new Date(`${d.startDate}T00:00:00.000Z`) } : {}),
    };

    // Resume: skip missed occurrences instead of flooding the ledger with backlog.
    if (d.isActive === true && !recurring.isActive) {
      const today = new Date();
      const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
      if (recurring.nextRunDate < todayUtc) {
        data.nextRunDate = todayUtc;
      }
    }
    if (d.isActive !== undefined) data.isActive = d.isActive;

    const updated = await db.recurring.update({
      where: { id },
      data,
      include: {
        category: true,
        account: { select: { name: true } },
        toAccount: { select: { name: true } },
      },
    });
    return NextResponse.json(serializeRecurring(updated));
  } catch (err) {
    console.error("recurring update error", err);
    return NextResponse.json({ error: "Could not update the recurring transaction." }, { status: 500 });
  }
}

// DELETE keeps already-posted transactions and transfers (they are real history).
export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await ctx.params;
  const recurring = await db.recurring.findFirst({ where: { id, userId: auth.user.id } });
  if (!recurring) return NextResponse.json({ error: "Recurring transaction not found." }, { status: 404 });

  const [txKept, trKept] = await Promise.all([
    db.transaction.count({ where: { recurringId: id } }),
    db.accountTransfer.count({ where: { recurringId: id } }),
  ]);
  // Detach transactions and transfers first (recurringId -> null) so FK constraints stay satisfied.
  await Promise.all([
    db.transaction.updateMany({ where: { recurringId: id }, data: { recurringId: null } }),
    db.accountTransfer.updateMany({ where: { recurringId: id }, data: { recurringId: null } }),
  ]);
  await db.recurring.delete({ where: { id } });
  return NextResponse.json({ id, transactionsKept: txKept + trKept });
}
