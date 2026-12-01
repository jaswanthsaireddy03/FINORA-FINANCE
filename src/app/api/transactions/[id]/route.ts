import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { serializeTransaction } from "@/lib/serialize";
import { checkBudgetNotifications } from "@/lib/seed";
import { monthKey, round2 } from "@/lib/format";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const updateSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"]).optional(),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999).optional(),
  description: z.string().trim().min(1, "Description is required").max(120).optional(),
  notes: z.string().max(500).nullable().optional(),
  date: z.string().regex(DATE_RE, "Invalid date").optional(),
  categoryId: z.string().optional(),
});

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await ctx.params;
  const tx = await db.transaction.findFirst({ where: { id, userId: auth.user.id }, include: { category: true } });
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

    const tx = await db.transaction.update({
      where: { id },
      data: {
        ...(data.type !== undefined ? { type: data.type } : {}),
        ...(data.amount !== undefined ? { amount: round2(data.amount) } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.notes !== undefined ? { notes: data.notes || null } : {}),
        ...(data.date !== undefined ? { date: new Date(`${data.date}T00:00:00.000Z`) } : {}),
        categoryId: newCategoryId,
      },
      include: { category: true },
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
