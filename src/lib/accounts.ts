// Server-side accounting core for bank accounts, savings and transfers.
//
// DESIGN: account balances are never stored — they are always DERIVED from
// movement records (opening balances + every credit/debit). This makes edits,
// deletes and cancellations recalculate everything automatically and makes it
// structurally impossible for a partial update to leave balances inconsistent.
//
// ACCOUNTING RULES (Module 8 + Savings-Source rule):
//  · Account Balance = Opening + Credits − Debits.
//  · A transfer between own accounts is neither income nor expense.
//  · A savings deposit from a tracked account is an internal transfer (the
//    counter account is debited); an external deposit is new tracked money.
//  · SAVINGS-SOURCE RULE (Expense): an expense whose source account is
//    savings-marked CREDITS that account — the savings balance grows by the
//    amount while the available balance falls by it (the money moves out of
//    the spendable pool and lands in savings).
//  · SAVINGS-SOURCE RULE (Income): income received into a savings-marked
//    account credits it (savings grows) and leaves the available balance
//    unchanged (it is excluded from the spendable pool; see api/summary).
//  · Total Savings = Σ balances of savings-marked accounts.

import type { AccountTransfer, BankAccount, Prisma, SavingsTransaction, Transaction } from "@prisma/client";
import { db } from "@/lib/db";
import { round2 } from "@/lib/format";
import { ACCOUNT_TYPE_LABELS, ACCOUNT_PURPOSE_LABELS } from "@/lib/constants";

export { ACCOUNT_TYPE_LABELS, ACCOUNT_PURPOSE_LABELS };

export const ACCOUNT_TYPES = ["SAVINGS", "SALARY", "CURRENT", "CASH", "OTHER"] as const;
export const ACCOUNT_PURPOSES = ["DAILY", "SAVINGS", "SALARY", "EMERGENCY", "INVESTMENT", "OTHER"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export type AccountPurpose = (typeof ACCOUNT_PURPOSES)[number];
export type AccountStatus = "ACTIVE" | "INACTIVE";

// ---------- movement loading ----------

export const SAVINGS_ENTRY_TOKEN_PREFIX = "savings-entry:";

export function isLinkedSavingsEntryTx(t: { clientToken?: string | null }): boolean {
  return Boolean(t.clientToken?.startsWith(SAVINGS_ENTRY_TOKEN_PREFIX));
}

export function linkedSavingsEntryId(clientToken?: string | null): string | null {
  if (!clientToken?.startsWith(SAVINGS_ENTRY_TOKEN_PREFIX)) return null;
  return clientToken.slice(SAVINGS_ENTRY_TOKEN_PREFIX.length) || null;
}

export interface MovementRows {
  accounts: BankAccount[];
  transfers: Pick<AccountTransfer, "id" | "fromAccountId" | "toAccountId" | "amount" | "date" | "status">[];
  savingsTxs: Pick<SavingsTransaction, "id" | "accountId" | "counterAccountId" | "type" | "amount" | "date">[];
  txs: (Pick<Transaction, "id" | "accountId" | "type" | "amount" | "date"> & { clientToken?: string | null })[];
}

/** Loads every balance-affecting movement for a user in 4 queries (small for a
 *  personal ledger), then everything — balances, series, alerts — is computed
 *  in memory from this single consistent snapshot. */
export async function loadMovements(userId: string): Promise<MovementRows> {
  const [accounts, transfers, savingsTxs, txs] = await Promise.all([
    db.bankAccount.findMany({ where: { userId } }),
    db.accountTransfer.findMany({
      where: { userId },
      select: { id: true, fromAccountId: true, toAccountId: true, amount: true, date: true, status: true },
      orderBy: { date: "desc" },
    }),
    db.savingsTransaction.findMany({
      where: { userId },
      select: { id: true, accountId: true, counterAccountId: true, type: true, amount: true, date: true },
      orderBy: { date: "desc" },
    }),
    db.transaction.findMany({
      where: { userId, accountId: { not: null } },
      select: { id: true, accountId: true, type: true, amount: true, date: true, clientToken: true },
      orderBy: { date: "desc" },
    }),
  ]);
  return { accounts, transfers, savingsTxs, txs };
}

// ---------- balance computation ----------

export interface AccountComputed {
  credits: number;
  debits: number;
  balance: number; // opening + credits − debits
}

/** Derived balances for every account. `before` limits movements to a cutoff
 *  (balance-as-of). Cancelled transfers are excluded. */
export function computeBalances(rows: MovementRows, opts: { before?: Date } = {}): Map<string, AccountComputed> {
  const map = new Map<string, AccountComputed>();
  for (const a of rows.accounts) map.set(a.id, { credits: 0, debits: 0, balance: a.openingBalance });
  const cutoff = opts.before ? opts.before.getTime() : Number.POSITIVE_INFINITY;

  const credit = (id: string, amt: number) => {
    const e = map.get(id);
    if (e) {
      e.credits = round2(e.credits + amt);
      e.balance = round2(e.balance + amt);
    }
  };
  const debit = (id: string, amt: number) => {
    const e = map.get(id);
    if (e) {
      e.debits = round2(e.debits + amt);
      e.balance = round2(e.balance - amt);
    }
  };

  for (const t of rows.transfers) {
    if (t.status !== "COMPLETED" || t.date.getTime() > cutoff) continue;
    debit(t.fromAccountId, t.amount);
    credit(t.toAccountId, t.amount);
  }
  for (const s of rows.savingsTxs) {
    if (s.date.getTime() > cutoff) continue;
    if (s.type === "DEPOSIT") {
      credit(s.accountId, s.amount);
      if (s.counterAccountId) debit(s.counterAccountId, s.amount);
    } else {
      debit(s.accountId, s.amount);
      if (s.counterAccountId) credit(s.counterAccountId, s.amount);
    }
  }
  // Savings-source rule: an expense sourced from a savings-marked account
  // CREDITS the account (savings grows by the amount) instead of debiting it.
  // Income into a savings account credits it as before. Because balances are
  // purely derived here, editing/deleting a transaction automatically reverses
  // its previous effect and applies the corrected one — no stored balances to
  // drift and no possibility of duplicate updates.
  const savingsAccountIds = new Set(rows.accounts.filter(isSavingsAccount).map((a) => a.id));
  for (const t of rows.txs) {
    if (!t.accountId || t.date.getTime() > cutoff) continue;
    // Linked savings-entry ledger rows mirror a SavingsTransaction already accounted for above.
    if (isLinkedSavingsEntryTx(t)) continue;
    if (t.type === "INCOME") credit(t.accountId, t.amount);
    else if (savingsAccountIds.has(t.accountId)) credit(t.accountId, t.amount);
    else debit(t.accountId, t.amount);
  }
  return map;
}

/** Convenience: balance of one account (0 when unknown). */
export function balanceOf(balances: Map<string, AccountComputed>, accountId: string): number {
  return balances.get(accountId)?.balance ?? 0;
}

// ---------- savings semantics ----------

/** An account is "savings-marked" when its type is a savings account or its
 *  purpose is savings / emergency fund. Drives all savings totals & warnings. */
export function isSavingsAccount(a: Pick<BankAccount, "type" | "purpose">): boolean {
  return a.type === "SAVINGS" || a.purpose === "SAVINGS" || a.purpose === "EMERGENCY";
}

export interface SavingsFlows {
  /** Money that entered savings accounts in the window (deposits, transfers in,
   *  income received into savings, savings-sourced expenses — which credit the
   *  account per the savings-source rule — and withdrawal legs back into savings). */
  inflow: number;
  /** Money that left savings accounts (withdrawals, transfers out, deposit legs
   *  out of savings — savings-sourced expenses no longer appear here because
   *  they increase, not decrease, the savings balance). */
  outflow: number;
  inflowByDay: Map<string, number>; // dateKey -> amount
  outflowByDay: Map<string, number>;
}

/** Savings inflow/outflow for a date window, per the Module 8 definitions. */
export function computeSavingsFlows(rows: MovementRows, from: Date, to: Date): SavingsFlows {
  const savingsIds = new Set(rows.accounts.filter(isSavingsAccount).map((a) => a.id));
  const inflowByDay = new Map<string, number>();
  const outflowByDay = new Map<string, number>();
  let inflow = 0;
  let outflow = 0;

  const inRange = (d: Date) => d.getTime() >= from.getTime() && d.getTime() <= to.getTime();
  const bump = (map: Map<string, number>, d: Date, amt: number) => {
    const k = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
    map.set(k, round2((map.get(k) ?? 0) + amt));
  };
  const addIn = (d: Date, amt: number) => {
    inflow = round2(inflow + amt);
    bump(inflowByDay, d, amt);
  };
  const addOut = (d: Date, amt: number) => {
    outflow = round2(outflow + amt);
    bump(outflowByDay, d, amt);
  };

  for (const t of rows.transfers) {
    if (t.status !== "COMPLETED" || !inRange(t.date)) continue;
    if (savingsIds.has(t.toAccountId)) addIn(t.date, t.amount);
    if (savingsIds.has(t.fromAccountId)) addOut(t.date, t.amount);
  }
  for (const s of rows.savingsTxs) {
    if (!inRange(s.date)) continue;
    if (s.type === "DEPOSIT") {
      if (savingsIds.has(s.accountId)) addIn(s.date, s.amount);
      if (s.counterAccountId && savingsIds.has(s.counterAccountId)) addOut(s.date, s.amount);
    } else {
      if (savingsIds.has(s.accountId)) addOut(s.date, s.amount);
      if (s.counterAccountId && savingsIds.has(s.counterAccountId)) addIn(s.date, s.amount);
    }
  }
  for (const t of rows.txs) {
    if (!t.accountId || !inRange(t.date)) continue;
    if (isLinkedSavingsEntryTx(t)) continue;
    // Savings-source rule: a transaction sourced from a savings-marked account
    // always ADDS to the savings balance — income received into savings and
    // savings-sourced expenses both credit the account — so both count as
    // savings inflow here.
    if (savingsIds.has(t.accountId)) addIn(t.date, t.amount);
  }

  return { inflow, outflow, inflowByDay, outflowByDay };
}

/** Net spendable-pool adjustment for transfers and unlinked savings movements
 *  between non-savings accounts and savings-marked accounts. Linked savings
 *  entries already adjust the dashboard's Available Balance via their paired
 *  Transaction row, so they are skipped here to avoid double-counting. */
export function computeSavingsSpendableAdjustment(rows: MovementRows): number {
  const savingsIds = new Set(rows.accounts.filter(isSavingsAccount).map((a) => a.id));
  const linkedEntryIds = new Set(
    rows.txs.map((t) => linkedSavingsEntryId(t.clientToken)).filter((id): id is string => Boolean(id))
  );

  let delta = 0;
  for (const t of rows.transfers) {
    if (t.status !== "COMPLETED") continue;
    const fromSav = savingsIds.has(t.fromAccountId);
    const toSav = savingsIds.has(t.toAccountId);
    if (!fromSav && toSav) delta = round2(delta - t.amount);
    else if (fromSav && !toSav) delta = round2(delta + t.amount);
  }
  for (const s of rows.savingsTxs) {
    if (linkedEntryIds.has(s.id) || !s.counterAccountId) continue;
    const accSav = savingsIds.has(s.accountId);
    const counterSav = savingsIds.has(s.counterAccountId);
    if (s.type === "DEPOSIT" && accSav && !counterSav) {
      delta = round2(delta - s.amount);
    } else if (s.type === "WITHDRAWAL" && accSav && !counterSav) {
      delta = round2(delta + s.amount);
    }
  }
  return delta;
}

/** Total savings = Σ current balances of savings-marked accounts. */
export function totalSavings(rows: MovementRows, balances: Map<string, AccountComputed>): number {
  let total = 0;
  for (const a of rows.accounts) {
    if (isSavingsAccount(a)) total = round2(total + (balances.get(a.id)?.balance ?? 0));
  }
  return total;
}

// ---------- debit validation ----------

/** Validates that debiting `amount` from `account` is allowed, honouring the
 *  overdraft rule (negative balances blocked unless explicitly enabled).
 *  `adjust` temporarily credits the account (used when editing a record so its
 *  own previous effect is excluded from the check). Returns an error message or null. */
export function validateDebit(
  account: Pick<BankAccount, "name" | "allowOverdraft">,
  balance: number,
  amount: number,
  adjust = 0
): string | null {
  const available = round2(balance + adjust);
  if (amount > available && !account.allowOverdraft) {
    return `This expense exceeds the available balance of ${account.name} (${available.toFixed(2)} available). Enable overdraft on the account or reduce the amount.`;
  }
  return null;
}

// ---------- savings history filter presets (user's local timezone) ----------

export const SAVINGS_PRESETS = ["today", "thisWeek", "thisMonth", "lastMonth", "thisYear", "lastYear", "all", "custom"] as const;
export type SavingsPreset = (typeof SAVINGS_PRESETS)[number];

/** Resolves a history filter preset to an inclusive UTC date window. */
export function savingsPresetRange(preset: SavingsPreset, customFrom?: string, customTo?: string): { from: Date; to: Date } | null {
  const now = new Date();
  const dayMs = 86_400_000;
  const todayUtc = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const startOfYear = new Date(Date.UTC(now.getFullYear(), 0, 1));

  const endOfDay = (d: Date) => new Date(d.getTime() + dayMs - 1);
  const monthStart = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1));
  const monthEnd = endOfDay(new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0)));
  const prevStart = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1));
  const prevEnd = endOfDay(new Date(Date.UTC(now.getFullYear(), now.getMonth(), 0)));

  switch (preset) {
    case "today":
      return { from: todayUtc, to: endOfDay(todayUtc) };
    case "thisWeek": {
      // Monday-start week, computed in the user's local timezone.
      const dow = (now.getDay() + 6) % 7; // Mon=0 … Sun=6
      const weekStart = new Date(todayUtc.getTime() - dow * dayMs);
      return { from: weekStart, to: endOfDay(new Date(weekStart.getTime() + 6 * dayMs)) };
    }
    case "thisMonth":
      return { from: monthStart, to: monthEnd };
    case "lastMonth":
      return { from: prevStart, to: prevEnd };
    case "thisYear":
      return { from: startOfYear, to: endOfDay(todayUtc) };
    case "lastYear":
      return {
        from: new Date(Date.UTC(now.getFullYear() - 1, 0, 1)),
        to: endOfDay(new Date(Date.UTC(now.getFullYear(), 0, 0))),
      };
    case "custom":
      if (!customFrom || !customTo) return null;
      return { from: new Date(`${customFrom}T00:00:00.000Z`), to: new Date(`${customTo}T23:59:59.999Z`) };
    case "all":
    default:
      return null; // no date filter
  }
}

export const TX_OPTS = { maxWait: 10_000, timeout: 15_000 } as const;

export function linkedSavingsTxType(
  type: string,
  counterAccountId?: string | null
): "INCOME" | "EXPENSE" | null {
  if (type === "WITHDRAWAL" && !counterAccountId) return null;
  return type === "DEPOSIT" && Boolean(counterAccountId) ? "EXPENSE" : "INCOME";
}

export async function ensureSavingsCategoryId(
  userId: string,
  txType: "INCOME" | "EXPENSE"
): Promise<string> {
  const existing = await db.category.findFirst({
    where: { userId, type: txType, name: "Savings" },
    select: { id: true },
  });
  if (existing) return existing.id;
  const created = await db.category.upsert({
    where: { userId_type_name: { userId, type: txType, name: "Savings" } },
    update: {},
    create: {
      userId,
      type: txType,
      name: "Savings",
      color: txType === "EXPENSE" ? "#f59e0b" : "#10b981",
      isCustom: false,
    },
    select: { id: true },
  });
  return created.id;
}

/** Keeps a matching Transaction Ledger row synchronized with a SavingsTransaction
 *  so savings deposits (with source of money or external) and internal
 *  withdrawals appear in the Transaction Ledger and update the dashboard. */
export async function syncLinkedSavingsTransaction(
  txClient: Prisma.TransactionClient,
  params: {
    userId: string;
    entry: Pick<SavingsTransaction, "id" | "type" | "amount" | "date" | "description" | "notes" | "accountId" | "counterAccountId">;
    accountName: string;
    counterName?: string | null;
    categoryId?: string;
    isCreate?: boolean;
  }
): Promise<void> {
  const { userId, entry, accountName, counterName, categoryId: preResolvedCategoryId, isCreate } = params;
  const clientToken = `${SAVINGS_ENTRY_TOKEN_PREFIX}${entry.id}`;

  if (entry.type === "WITHDRAWAL" && !entry.counterAccountId) {
    if (!isCreate) {
      await txClient.transaction.deleteMany({ where: { userId, clientToken } });
    }
    return;
  }

  const isInternalDeposit = entry.type === "DEPOSIT" && Boolean(entry.counterAccountId);
  const txType = isInternalDeposit ? "EXPENSE" : "INCOME";
  const txAccountId = entry.counterAccountId ?? entry.accountId;
  const catColor = txType === "EXPENSE" ? "#f59e0b" : "#10b981";
  const hint =
    entry.type === "DEPOSIT"
      ? entry.counterAccountId
        ? `Savings deposit (${counterName ?? "Account"} → ${accountName})`
        : `External savings deposit (→ ${accountName})`
      : `Savings withdrawal (${accountName} → ${counterName ?? "Account"})`;
  const txNotes = entry.notes ? `${entry.notes} · ${hint}` : hint;

  const categoryId =
    preResolvedCategoryId ??
    (
      await txClient.category.upsert({
        where: { userId_type_name: { userId, type: txType, name: "Savings" } },
        update: {},
        create: { userId, type: txType, name: "Savings", color: catColor, isCustom: false },
        select: { id: true },
      })
    ).id;

  const payload = {
    type: txType,
    amount: round2(entry.amount),
    description: entry.description,
    notes: txNotes,
    date: entry.date,
    categoryId,
    accountId: txAccountId,
  };

  if (isCreate) {
    await txClient.transaction.create({
      data: { userId, ...payload, clientToken },
    });
    return;
  }

  await txClient.transaction.upsert({
    where: { clientToken },
    update: payload,
    create: { userId, ...payload, clientToken },
  });
}
