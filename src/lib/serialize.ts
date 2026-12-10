// Server-side helpers for transaction serialization (shared by API routes).
import type { AccountTransfer, BankAccount, Category, Goal, NetWorthItem, Prisma, RecurringBill, SavingsTransaction, Transaction } from "@prisma/client";
import type { AccountComputed } from "@/lib/accounts";
import { isSavingsAccount } from "@/lib/accounts";

export function serializeCategory(c: Category) {
  return { id: c.id, name: c.name, type: c.type, color: c.color, isCustom: c.isCustom };
}

export function serializeTransaction(t: Transaction & { category: Category; account?: Pick<BankAccount, "name"> | null }) {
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
    accountId: t.accountId,
    accountName: t.account?.name ?? null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  };
}

export function serializeGoal(g: Goal & { account?: Pick<BankAccount, "name"> | null }) {
  const progress = g.targetAmount > 0 ? Math.min(100, Math.round((g.savedAmount / g.targetAmount) * 100)) : 0;
  return {
    id: g.id,
    name: g.name,
    targetAmount: g.targetAmount,
    savedAmount: g.savedAmount,
    targetDate: g.targetDate ? g.targetDate.toISOString() : null,
    description: g.description,
    accountId: g.accountId,
    accountName: g.account?.name ?? null,
    progress,
    createdAt: g.createdAt.toISOString(),
  };
}

export function serializeAccount(a: BankAccount, computed?: AccountComputed) {
  return {
    id: a.id,
    name: a.name,
    bankName: a.bankName,
    type: a.type,
    last4: a.last4,
    openingBalance: a.openingBalance,
    purpose: a.purpose,
    minBalance: a.minBalance,
    allowOverdraft: a.allowOverdraft,
    status: a.status,
    isSavings: isSavingsAccount(a),
    balance: computed?.balance ?? a.openingBalance,
    credits: computed?.credits ?? 0,
    debits: computed?.debits ?? 0,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

export function serializeSavingsEntry(
  s: SavingsTransaction & { account: BankAccount; counter?: BankAccount | null }
) {
  return {
    id: s.id,
    accountId: s.accountId,
    account: { id: s.account.id, name: s.account.name, bankName: s.account.bankName },
    type: s.type,
    amount: s.amount,
    date: s.date.toISOString(),
    description: s.description,
    notes: s.notes,
    sourceType: s.sourceType,
    counterAccountId: s.counterAccountId,
    counterName: s.counter?.name ?? null,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

export function serializeTransfer(
  t: AccountTransfer & { from: BankAccount; to: BankAccount }
) {
  return {
    id: t.id,
    fromAccountId: t.fromAccountId,
    toAccountId: t.toAccountId,
    fromName: t.from.name,
    toName: t.to.name,
    amount: t.amount,
    date: t.date.toISOString(),
    description: t.description,
    notes: t.notes,
    status: t.status,
    createdAt: t.createdAt.toISOString(),
  };
}

export function serializeBill(b: RecurringBill & { account?: BankAccount | null }) {
  const todayUtc = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");
  const daysUntilDue = Math.round((b.dueDate.getTime() - todayUtc.getTime()) / 86_400_000);
  return {
    id: b.id,
    name: b.name,
    amount: b.amount,
    dueDate: b.dueDate.toISOString(),
    frequency: b.frequency,
    accountId: b.accountId,
    accountName: b.account?.name ?? null,
    reminderDaysBefore: b.reminderDaysBefore,
    notes: b.notes,
    lastPaidAt: b.lastPaidAt ? b.lastPaidAt.toISOString() : null,
    isActive: b.isActive,
    daysUntilDue,
    createdAt: b.createdAt.toISOString(),
  };
}

export function serializeNetWorthItem(n: NetWorthItem) {
  return {
    id: n.id,
    kind: n.kind,
    category: n.category,
    name: n.name,
    amount: n.amount,
    notes: n.notes,
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt.toISOString(),
  };
}

/** Builds the scoped Prisma `where` for transaction filters. */
export function buildTxWhere(
  userId: string,
  f: {
    search?: string | null;
    type?: string | null;
    categoryId?: string | null;
    accountId?: string | null;
    from?: Date | null;
    to?: Date | null;
    minAmount?: number | null;
    maxAmount?: number | null;
  }
): Prisma.TransactionWhereInput {
  const where: Prisma.TransactionWhereInput = { userId };
  if (f.type === "INCOME" || f.type === "EXPENSE") where.type = f.type;
  if (f.categoryId) where.categoryId = f.categoryId;
  if (f.accountId) where.accountId = f.accountId;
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
