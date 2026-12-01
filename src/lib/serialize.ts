// Server-side helpers for transaction serialization (shared by API routes).
import type { Category, Prisma, Transaction } from "@prisma/client";

export function serializeCategory(c: Category) {
  return { id: c.id, name: c.name, type: c.type, color: c.color, isCustom: c.isCustom };
}

export function serializeTransaction(t: Transaction & { category: Category }) {
  return {
    id: t.id,
    type: t.type,
    amount: t.amount,
    description: t.description,
    notes: t.notes,
    date: t.date.toISOString(),
    categoryId: t.categoryId,
    category: serializeCategory(t.category),
    recurringId: t.recurringId,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

/** Builds the scoped Prisma `where` for transaction filters. */
export function buildTxWhere(
  userId: string,
  f: {
    search?: string | null;
    type?: string | null;
    categoryId?: string | null;
    from?: Date | null;
    to?: Date | null;
    minAmount?: number | null;
    maxAmount?: number | null;
  }
): Prisma.TransactionWhereInput {
  const where: Prisma.TransactionWhereInput = { userId };
  if (f.type === "INCOME" || f.type === "EXPENSE") where.type = f.type;
  if (f.categoryId) where.categoryId = f.categoryId;
  if (f.search) where.description = { contains: f.search };
  if (f.from || f.to) {
    where.date = {};
    if (f.from) where.date.gte = f.from;
    if (f.to) where.date.lte = f.to;
  }
  if (f.minAmount != null || f.maxAmount != null) {
    where.amount = {};
    if (f.minAmount != null) where.amount.gte = f.minAmount;
    if (f.maxAmount != null) where.amount.lte = f.maxAmount;
  }
  return where;
}
