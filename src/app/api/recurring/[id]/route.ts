import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { serializeRecurring } from "@/lib/recurring-helpers";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const updateSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"]).optional(),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999).optional(),
  description: z.string().trim().min(1, "Description is required").max(120).optional(),
  notes: z.string().max(500).nullable().optional(),
  categoryId: z.string().optional(),
  accountId: z.string().nullable().optional(),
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
    const newCategoryId = d.categoryId ?? recurring.categoryId;

    const category = await db.category.findFirst({ where: { id: newCategoryId, userId: auth.user.id, type: newType } });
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

    const data: Record<string, unknown> = {
      ...(d.type !== undefined ? { type: d.type } : {}),
      ...(d.amount !== undefined ? { amount: d.amount } : {}),
      ...(d.description !== undefined ? { description: d.description } : {}),
      ...(d.notes !== undefined ? { notes: d.notes || null } : {}),
      ...(d.categoryId !== undefined ? { categoryId: d.categoryId } : {}),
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
      include: { category: true, account: { select: { name: true } } },
    });
    return NextResponse.json(serializeRecurring(updated));
  } catch (err) {
    console.error("recurring update error", err);
    return NextResponse.json({ error: "Could not update the recurring transaction." }, { status: 500 });
  }
}

// DELETE keeps already-posted transactions (they are real history).
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await ctx.params;
  const recurring = await db.recurring.findFirst({ where: { id, userId: auth.user.id } });
  if (!recurring) return NextResponse.json({ error: "Recurring transaction not found." }, { status: 404 });

  const kept = await db.transaction.count({ where: { recurringId: id } });
  // Detach transactions first (recurringId → null) so FK constraint is satisfied.
  await db.transaction.updateMany({ where: { recurringId: id }, data: { recurringId: null } });
  await db.recurring.delete({ where: { id } });
  return NextResponse.json({ id, transactionsKept: kept });
}
