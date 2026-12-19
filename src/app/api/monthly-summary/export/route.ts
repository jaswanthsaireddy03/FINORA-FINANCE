import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { ensureSettings } from "@/lib/seed";
import { getBudgetStatus, getCategoryBudgets } from "@/lib/budget";
import {
  balanceOf,
  computeBalances,
  computeSavingsFlows,
  isSavingsAccount,
  loadMovements,
  totalSavings,
} from "@/lib/accounts";
import { addMonths, dateKey, formatMonth, monthRange, round2, safeDiv } from "@/lib/format";
import type { MonthlyExportBundle } from "@/lib/monthly-export";

export const dynamic = "force-dynamic";

const MONTH_RE = /^\d{4}-\d{2}$/;

// GET /api/monthly-summary/export?month=YYYY-MM
// Returns the complete, unpaginated monthly financial dataset for PDF & CSV exports.
export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const userId = auth.user.id;

  const month = req.nextUrl.searchParams.get("month") ?? "";
  if (!MONTH_RE.test(month)) {
    return NextResponse.json({ error: "Invalid month parameter." }, { status: 400 });
  }
  const tzParam = Number(req.nextUrl.searchParams.get("tzOffset") ?? "0");
  const tzOffsetMinutes = Number.isFinite(tzParam) ? tzParam : 0;

  const { from, to } = monthRange(month);
  const beforeMonthCutoff = new Date(from.getTime() - 1);
  const sixMonthsStart = monthRange(addMonths(month, -5)).from;

  const [
    settings,
    rows,
    monthTxs,
    priorTxs,
    monthSavingsTxs,
    monthTransfers,
    budgetStatus,
    categoryBudgets,
    recurrings,
    bills,
    goals,
    trendTxs,
  ] = await Promise.all([
    ensureSettings(userId),
    loadMovements(userId),
    db.transaction.findMany({
      where: { userId, date: { gte: from, lte: to } },
      include: { category: true, account: true },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    db.transaction.findMany({
      where: { userId, date: { lt: from } },
      select: { type: true, amount: true, accountId: true },
    }),
    db.savingsTransaction.findMany({
      where: { userId, date: { gte: from, lte: to } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    db.accountTransfer.findMany({
      where: { userId, status: "COMPLETED", date: { gte: from, lte: to } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    getBudgetStatus(userId, month),
    getCategoryBudgets(userId, month),
    db.recurring.findMany({
      where: { userId },
      include: { category: true, account: { select: { name: true } }, toAccount: { select: { name: true } } },
      orderBy: [{ isActive: "desc" }, { nextRunDate: "asc" }],
    }),
    db.recurringBill.findMany({
      where: { userId },
      include: { account: true },
      orderBy: [{ isActive: "desc" }, { dueDate: "asc" }],
    }),
    db.goal.findMany({
      where: { userId },
      include: { account: true },
      orderBy: { createdAt: "asc" },
    }),
    db.transaction.findMany({
      where: { userId, date: { gte: sixMonthsStart, lte: to } },
      select: { type: true, amount: true, date: true },
    }),
  ]);

  const savingsIds = new Set(rows.accounts.filter(isSavingsAccount).map((a) => a.id));
  const accountById = new Map(rows.accounts.map((a) => [a.id, a]));

  // Period-aware Available Balance (exact FINORA formula: opening + inc - exp - savingsSourcedInc)
  let priorIncome = 0;
  let priorExpenses = 0;
  let priorSavingsInc = 0;
  for (const t of priorTxs) {
    if (t.type === "INCOME") {
      priorIncome += t.amount;
      if (t.accountId && savingsIds.has(t.accountId)) priorSavingsInc += t.amount;
    } else {
      priorExpenses += t.amount;
    }
  }
  const openingAvailableBalance = round2(settings.openingBalance + priorIncome - priorExpenses - priorSavingsInc);

  let monthIncome = 0;
  let monthExpenses = 0;
  let monthSavingsInc = 0;
  let regularIncome = 0;
  for (const t of monthTxs) {
    if (t.type === "INCOME") {
      monthIncome += t.amount;
      if (t.accountId && savingsIds.has(t.accountId)) monthSavingsInc += t.amount;
      else regularIncome += t.amount;
    } else {
      monthExpenses += t.amount;
    }
  }
  monthIncome = round2(monthIncome);
  monthExpenses = round2(monthExpenses);
  monthSavingsInc = round2(monthSavingsInc);
  regularIncome = round2(regularIncome);
  const netCashflow = round2(monthIncome - monthExpenses);
  const closingAvailableBalance = round2(openingAvailableBalance + monthIncome - monthExpenses - monthSavingsInc);
  const savingsRate = round2(safeDiv(netCashflow, monthIncome) * 100);

  // Account & Savings balances (before month vs end of month)
  const balBefore = computeBalances(rows, { before: beforeMonthCutoff });
  const balEnd = computeBalances(rows, { before: to });
  const savingsFlows = computeSavingsFlows(rows, from, to);
  const savingsNet = round2(savingsFlows.inflow - savingsFlows.outflow);
  const openingSavingsBalance = totalSavings(rows, balBefore);
  const closingSavingsBalance = totalSavings(rows, balEnd);

  // Income & Expense breakdown maps
  const incMap = new Map<string, { amount: number; count: number }>();
  const expMap = new Map<string, { amount: number; count: number }>();
  for (const t of monthTxs) {
    const map = t.type === "INCOME" ? incMap : expMap;
    const prev = map.get(t.category.name) ?? { amount: 0, count: 0 };
    map.set(t.category.name, { amount: round2(prev.amount + t.amount), count: prev.count + 1 });
  }
  const incomeBySource = [...incMap.entries()]
    .map(([name, v]) => ({ name, amount: v.amount, count: v.count, percentage: round2(safeDiv(v.amount, monthIncome) * 100) }))
    .sort((a, b) => b.amount - a.amount);
  const expenseByCategory = [...expMap.entries()]
    .map(([name, v]) => ({ name, amount: v.amount, count: v.count, percentage: round2(safeDiv(v.amount, monthExpenses) * 100) }))
    .sort((a, b) => b.amount - a.amount);

  // Bank accounts summary (period credits/debits = balEnd - balBefore)
  const accountTxCounts = new Map<string, number>();
  for (const t of monthTxs) {
    if (t.accountId) accountTxCounts.set(t.accountId, (accountTxCounts.get(t.accountId) ?? 0) + 1);
  }
  for (const s of monthSavingsTxs) {
    accountTxCounts.set(s.accountId, (accountTxCounts.get(s.accountId) ?? 0) + 1);
    if (s.counterAccountId) accountTxCounts.set(s.counterAccountId, (accountTxCounts.get(s.counterAccountId) ?? 0) + 1);
  }
  for (const tr of monthTransfers) {
    accountTxCounts.set(tr.fromAccountId, (accountTxCounts.get(tr.fromAccountId) ?? 0) + 1);
    accountTxCounts.set(tr.toAccountId, (accountTxCounts.get(tr.toAccountId) ?? 0) + 1);
  }

  const accounts = rows.accounts.map((a) => {
    const start = balBefore.get(a.id);
    const end = balEnd.get(a.id);
    return {
      id: a.id,
      name: a.name,
      bankName: a.bankName ?? "—",
      type: a.type,
      last4: a.last4 ? `••••${a.last4}` : "—",
      isSavings: isSavingsAccount(a),
      status: a.status,
      openingBalance: round2(start?.balance ?? a.openingBalance),
      credits: round2((end?.credits ?? 0) - (start?.credits ?? 0)),
      debits: round2((end?.debits ?? 0) - (start?.debits ?? 0)),
      closingBalance: round2(end?.balance ?? a.openingBalance),
      txCount: accountTxCounts.get(a.id) ?? 0,
    };
  });

  // Savings account distribution
  const savingsAccounts = accounts
    .filter((a) => a.isSavings)
    .map((a) => ({
      name: a.name,
      bankName: a.bankName,
      openingBalance: a.openingBalance,
      closingBalance: a.closingBalance,
      sharePct: round2(safeDiv(a.closingBalance, closingSavingsBalance) * 100),
    }));

  // Savings-related transactions (entries + savings-account transactions + savings-touching transfers)
  const savingsTransactions = [
    ...monthSavingsTxs.map((s) => {
      const acct = accountById.get(s.accountId);
      const counter = s.counterAccountId ? accountById.get(s.counterAccountId) : undefined;
      return {
        id: s.id,
        date: dateKey(s.date),
        description: s.description,
        categoryOrSource: counter ? `From/To ${counter.name}` : "Direct Savings",
        accountName: acct?.name ?? "—",
        bankName: acct?.bankName ?? "—",
        type: s.type === "DEPOSIT" ? "Savings Deposit" : "Savings Withdrawal",
        amount: round2(s.amount),
        isInflow: s.type === "DEPOSIT",
        notes: s.notes ?? "",
      };
    }),
    ...monthTxs
      .filter((t) => t.accountId && savingsIds.has(t.accountId))
      .map((t) => ({
        id: t.id,
        date: dateKey(t.date),
        description: t.description,
        categoryOrSource: t.category.name,
        accountName: t.account?.name ?? "—",
        bankName: t.account?.bankName ?? "—",
        type: t.type === "INCOME" ? "Savings-Source Income" : "Savings-Source Expense",
        amount: round2(t.amount),
        isInflow: true, // Both savings-source income and savings-source expense credit the savings pool per FINORA rules
        notes: t.notes ?? "",
      })),
    ...monthTransfers
      .filter((tr) => savingsIds.has(tr.fromAccountId) || savingsIds.has(tr.toAccountId))
      .map((tr) => {
        const toSavings = savingsIds.has(tr.toAccountId);
        const fromAcct = accountById.get(tr.fromAccountId);
        const toAcct = accountById.get(tr.toAccountId);
        const fromName = fromAcct?.name ?? "Account";
        const toName = toAcct?.name ?? "Account";
        return {
          id: tr.id,
          date: dateKey(tr.date),
          description: tr.description || `${fromName} → ${toName}`,
          categoryOrSource: "Internal Transfer",
          accountName: `${fromName} → ${toName}`,
          bankName: toAcct?.bankName ?? fromAcct?.bankName ?? "—",
          type: toSavings ? "Transfer to Savings" : "Transfer from Savings",
          amount: round2(tr.amount),
          isInflow: toSavings,
          notes: tr.notes ?? "",
        };
      }),
  ].sort((a, b) => b.date.localeCompare(a.date));

  // Complete chronological register (all qualifying month records)
  const register = [
    ...monthTxs.map((t) => {
      const isSav = Boolean(t.accountId && savingsIds.has(t.accountId));
      return {
        id: t.id,
        date: dateKey(t.date),
        createdAt: t.createdAt.toISOString(),
        description: t.description,
        category: t.category.name,
        transactionType: t.type === "INCOME" ? "Income" : "Expense",
        accountName: t.account?.name ?? "Unassigned",
        bankName: t.account?.bankName ?? "—",
        amount: round2(t.amount),
        currency: settings.currency,
        isSavingsSourced: isSav && t.type === "INCOME",
        savingsClassification: isSav
          ? t.type === "INCOME"
            ? "Savings-Source Income"
            : "Savings-Source Expense (Credits Savings)"
          : "Regular",
        notes: t.notes ?? "",
      };
    }),
    ...monthSavingsTxs.map((s) => {
      const acct = accountById.get(s.accountId);
      return {
        id: s.id,
        date: dateKey(s.date),
        createdAt: s.createdAt.toISOString(),
        description: s.description,
        category: "Savings",
        transactionType: s.type === "DEPOSIT" ? "Savings Contribution" : "Savings Withdrawal",
        accountName: acct?.name ?? "—",
        bankName: acct?.bankName ?? "—",
        amount: round2(s.amount),
        currency: settings.currency,
        isSavingsSourced: false,
        savingsClassification: s.type === "DEPOSIT" ? "Savings Inflow" : "Savings Outflow",
        notes: s.notes ?? "",
      };
    }),
    ...monthTransfers.map((tr) => {
      const fromAcct = accountById.get(tr.fromAccountId);
      const toAcct = accountById.get(tr.toAccountId);
      const fromName = fromAcct?.name ?? "Account";
      const toName = toAcct?.name ?? "Account";
      return {
        id: tr.id,
        date: dateKey(tr.date),
        createdAt: tr.createdAt.toISOString(),
        description: tr.description || `Transfer: ${fromName} → ${toName}`,
        category: "Transfer",
        transactionType: "Internal Transfer",
        accountName: `${fromName} → ${toName}`,
        bankName: toAcct?.bankName ?? fromAcct?.bankName ?? "—",
        amount: round2(tr.amount),
        currency: settings.currency,
        isSavingsSourced: false,
        savingsClassification:
          savingsIds.has(tr.toAccountId) && !savingsIds.has(tr.fromAccountId)
            ? "Internal Transfer to Savings (Excluded from Income/Expense)"
            : savingsIds.has(tr.fromAccountId) && !savingsIds.has(tr.toAccountId)
              ? "Internal Transfer from Savings (Excluded from Income/Expense)"
              : "Internal Transfer (Excluded from Income/Expense)",
        notes: tr.notes ?? "",
      };
    }),
  ].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));

  // 6-month trend & daily spending series for Page 7 charts
  const trendMap = new Map<string, { income: number; expenses: number }>();
  for (let i = 5; i >= 0; i--) {
    trendMap.set(addMonths(month, -i), { income: 0, expenses: 0 });
  }
  for (const t of trendTxs) {
    const mk = dateKey(t.date).slice(0, 7);
    const entry = trendMap.get(mk);
    if (!entry) continue;
    if (t.type === "INCOME") entry.income = round2(entry.income + t.amount);
    else entry.expenses = round2(entry.expenses + t.amount);
  }
  const monthlyTrend = [...trendMap.entries()].map(([mk, v]) => ({
    month: mk,
    label: formatMonth(mk, false),
    income: v.income,
    expenses: v.expenses,
    savings: round2(v.income - v.expenses),
  }));

  const dailyMap = new Map<string, { income: number; expenses: number }>();
  const daysInMonth = to.getUTCDate();
  for (let d = 1; d <= daysInMonth; d++) {
    const dk = `${month}-${String(d).padStart(2, "0")}`;
    dailyMap.set(dk, { income: 0, expenses: 0 });
  }
  for (const t of monthTxs) {
    const dk = dateKey(t.date);
    const entry = dailyMap.get(dk);
    if (!entry) continue;
    if (t.type === "INCOME") entry.income = round2(entry.income + t.amount);
    else entry.expenses = round2(entry.expenses + t.amount);
  }
  const dailySpending = [...dailyMap.entries()].map(([dk, v]) => ({
    date: dk,
    day: dk.slice(8),
    income: v.income,
    expenses: v.expenses,
  }));

  // Written insights from actual data
  const insights: string[] = [];
  if (monthTxs.length === 0) {
    insights.push(`No regular income or expense transactions were recorded in ${formatMonth(month, true)}.`);
  } else {
    insights.push(
      netCashflow >= 0
        ? `Positive net cashflow of ${settings.currency} ${netCashflow.toFixed(2)} (${savingsRate.toFixed(1)}% savings rate).`
        : `Monthly expenses exceeded income by ${settings.currency} ${Math.abs(netCashflow).toFixed(2)}.`
    );
    if (expenseByCategory[0]) {
      insights.push(
        `Top spending category: ${expenseByCategory[0].name} at ${expenseByCategory[0].percentage.toFixed(1)}% of monthly expenses (${expenseByCategory[0].count} transactions).`
      );
    }
    if (budgetStatus.hasBudget) {
      insights.push(
        `Budget utilization stands at ${budgetStatus.utilization.toFixed(1)}% (${budgetStatus.status.toUpperCase()}).`
      );
    }
    if (savingsFlows.inflow > 0 || savingsFlows.outflow > 0) {
      insights.push(
        `Savings activity: ${settings.currency} ${savingsFlows.inflow.toFixed(2)} added and ${settings.currency} ${savingsFlows.outflow.toFixed(2)} withdrawn (net ${savingsNet >= 0 ? "+" : ""}${savingsNet.toFixed(2)}).`
      );
    }
  }

  const nowMs = Date.now();
  const payload: MonthlyExportBundle = {
    meta: {
      month,
      label: formatMonth(month, true),
      generatedAt: new Date().toISOString(),
      userName: auth.user.name,
      currency: settings.currency,
      dateFormat: settings.dateFormat,
      tzOffsetMinutes,
    },
    overview: {
      openingAvailableBalance,
      closingAvailableBalance,
      income: monthIncome,
      regularIncome,
      savingsSourcedIncome: monthSavingsInc,
      expenses: monthExpenses,
      savingsAdded: savingsFlows.inflow,
      savingsWithdrawals: savingsFlows.outflow,
      netSavingsGrowth: savingsNet,
      netCashflow,
      savingsRate,
      totalTransactions: monthTxs.length,
      totalRegisterRecords: register.length,
    },
    incomeTransactions: monthTxs
      .filter((t) => t.type === "INCOME")
      .map((t) => ({
        id: t.id,
        date: dateKey(t.date),
        description: t.description,
        source: t.category.name,
        accountName: t.account?.name ?? "Unassigned",
        amount: round2(t.amount),
        isSavingsSourced: Boolean(t.accountId && savingsIds.has(t.accountId)),
      })),
    incomeBySource,
    expenseTransactions: monthTxs
      .filter((t) => t.type === "EXPENSE")
      .map((t) => ({
        id: t.id,
        date: dateKey(t.date),
        description: t.description,
        category: t.category.name,
        accountName: t.account?.name ?? "Unassigned",
        amount: round2(t.amount),
        isSavingsSourced: Boolean(t.accountId && savingsIds.has(t.accountId)),
      })),
    expenseByCategory,
    savings: {
      openingBalance: openingSavingsBalance,
      closingBalance: closingSavingsBalance,
      added: savingsFlows.inflow,
      withdrawn: savingsFlows.outflow,
      netGrowth: savingsNet,
      accountDistribution: savingsAccounts,
      transactions: savingsTransactions,
    },
    accounts,
    budget: {
      hasBudget: budgetStatus.hasBudget,
      limit: budgetStatus.limit,
      spent: budgetStatus.spent,
      remaining: budgetStatus.remaining,
      utilization: budgetStatus.utilization,
      status: budgetStatus.status,
      categories: categoryBudgets.map((cb) => ({
        category: cb.name,
        limit: cb.limit,
        spent: cb.spent,
        remaining: cb.remaining,
        utilization: cb.utilization,
        status: cb.status,
      })),
    },
    analytics: {
      monthlyTrend,
      dailySpending,
      insights,
    },
    recurring: recurrings.map((r) => ({
      description: r.description,
      type: r.type,
      amount: round2(r.amount),
      frequency: r.frequency,
      nextDueDate: dateKey(r.nextRunDate),
      category:
        r.category?.name ??
        (r.type === "TRANSFER" && r.account && r.toAccount
          ? `${r.account.name} -> ${r.toAccount.name}`
          : r.type === "TRANSFER"
            ? "Account Transfer"
            : "Uncategorized"),
      isActive: r.isActive,
    })),
    bills: bills.map((b) => {
      const diffDays = Math.ceil((b.dueDate.getTime() - nowMs) / 86_400_000);
      const status = !b.isActive ? "Paused" : diffDays < 0 ? `Overdue (${Math.abs(diffDays)}d)` : diffDays <= b.reminderDaysBefore ? "Due Soon" : "Upcoming";
      return {
        name: b.name,
        amount: round2(b.amount),
        dueDate: dateKey(b.dueDate),
        frequency: b.frequency,
        accountName: b.account?.name ?? "Unassigned",
        status,
      };
    }),
    goals: goals.map((g) => ({
      name: g.name,
      targetAmount: round2(g.targetAmount),
      savedAmount: round2(g.savedAmount),
      remaining: round2(Math.max(0, g.targetAmount - g.savedAmount)),
      completionPct: round2(Math.min(100, safeDiv(g.savedAmount, g.targetAmount) * 100)),
      accountName: g.account?.name ?? "No linked account",
    })),
    register,
  };

  return NextResponse.json(payload);
}
