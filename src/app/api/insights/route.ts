import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { computeBalances, computeSavingsFlows, isSavingsAccount, loadMovements } from "@/lib/accounts";
import { ensureSettings } from "@/lib/seed";
import { monthKey, monthRange, round2, safeDiv } from "@/lib/format";
import type { SpendingInsight } from "@/lib/types";

export const dynamic = "force-dynamic";

// GET /api/insights — spending insights generated ONLY from actual financial
// records (no fake data): top category, savings behaviour, daily burn rate,
// savings growth vs last month, richest account, spending from savings.
export async function GET() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  const settings = await ensureSettings(auth.user.id);
  const cur = settings.currency;

  const thisMonth = monthKey(new Date());
  const { from, to } = monthRange(thisMonth);
  const prev = monthRange(monthKey(new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() - 1, 1))));

  const [rows, catAgg, txAgg, savingPrevAgg] = await Promise.all([
    loadMovements(auth.user.id),
    db.transaction.groupBy({
      by: ["categoryId"],
      where: { userId: auth.user.id, type: "EXPENSE", date: { gte: from, lte: to } },
      _sum: { amount: true },
      _count: { id: true },
      orderBy: { _sum: { amount: "desc" } },
      take: 1,
    }),
    db.transaction.aggregate({
      where: { userId: auth.user.id, date: { gte: from, lte: to } },
      _sum: { amount: true },
      _count: { id: true },
    }),
    db.savingsTransaction.aggregate({
      where: { userId: auth.user.id, type: "DEPOSIT", date: { gte: prev.from, lte: prev.to } },
      _sum: { amount: true },
    }),
  ]);

  const insights: SpendingInsight[] = [];

  // 1. Highest expense category this month.
  if (catAgg.length > 0) {
    const top = catAgg[0];
    const category = await db.category.findUnique({ where: { id: top.categoryId } });
    if (category) {
      insights.push({
        id: "top-category",
        icon: "PieChart",
        tone: "neutral",
        title: `Top expense category: ${category.name}`,
        text: `${cur} ${(top._sum.amount ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })} across ${top._count.id} transaction${top._count.id === 1 ? "" : "s"} this month.`,
      });
    }
  }

  // 2. Total monthly savings (net growth) + comparison with last month.
  const curFlows = computeSavingsFlows(rows, from, to);
  const prevFlows = computeSavingsFlows(rows, prev.from, prev.to);
  const prevSavingsDeposits = savingPrevAgg._sum.amount ?? 0;
  const netGrowth = round2(curFlows.inflow - curFlows.outflow);
  const growthDelta = round2(netGrowth - (prevFlows.inflow - prevFlows.outflow));
  if (curFlows.inflow > 0 || curFlows.outflow > 0 || prevSavingsDeposits > 0) {
    insights.push({
      id: "monthly-savings",
      icon: "PiggyBank",
      tone: netGrowth >= 0 ? "positive" : "negative",
      title: `Net savings growth this month: ${cur} ${netGrowth.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`,
      text:
        prevFlows.inflow + prevFlows.outflow > 0
          ? `${growthDelta >= 0 ? "Up" : "Down"} ${cur} ${Math.abs(growthDelta).toLocaleString("en-IN", { maximumFractionDigits: 0 })} versus last month's net.`
          : "No savings activity recorded last month to compare against.",
    });
  }

  // 3. Average daily expenses this month.
  const monthExpenses = rows.txs.filter((t) => t.type === "EXPENSE" && t.date >= from && t.date <= to);
  const daysElapsed = Math.max(1, new Date().getUTCDate());
  const totalMonthExpenses = monthExpenses.reduce((s, t) => s + t.amount, 0);
  if (monthExpenses.length > 0) {
    insights.push({
      id: "avg-daily",
      icon: "TrendingDown",
      tone: "neutral",
      title: `Average daily spending: ${cur} ${(totalMonthExpenses / daysElapsed).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`,
      text: `${cur} ${totalMonthExpenses.toLocaleString("en-IN", { maximumFractionDigits: 0 })} spent so far over ${daysElapsed} day${daysElapsed === 1 ? "" : "s"}.`,
    });
  } else {
    void txAgg;
  }

  // 4. Bank account with the highest balance.
  const balances = computeBalances(rows);
  const sortedAccounts = rows.accounts
    .map((a) => ({ a, balance: balances.get(a.id)?.balance ?? 0 }))
    .sort((x, y) => y.balance - x.balance);
  if (sortedAccounts.length > 0 && sortedAccounts[0].balance > 0) {
    insights.push({
      id: "top-account",
      icon: "Landmark",
      tone: "positive",
      title: `Highest balance: ${sortedAccounts[0].a.name}`,
      text: `${cur} ${sortedAccounts[0].balance.toLocaleString("en-IN", { maximumFractionDigits: 0 })}${
        sortedAccounts[0].a.bankName ? ` at ${sortedAccounts[0].a.bankName}` : ""
      } — ${Math.round(safeDiv(sortedAccounts[0].balance, Math.max(1, Math.abs(sortedAccounts.reduce((s, x) => s + x.balance, 0))) * 100))}% of your tracked money.`,
    });
  }

  // 5. Spending directly from savings accounts this month.
  const savingsIds = new Set(rows.accounts.filter(isSavingsAccount).map((a) => a.id));
  const savingsSpend = monthExpenses.filter((t) => t.accountId && savingsIds.has(t.accountId));
  const savingsSpendTotal = savingsSpend.reduce((s, t) => round2(s + t.amount), 0);
  if (savingsSpendTotal > 0) {
    insights.push({
      id: "savings-spend",
      icon: "AlertTriangle",
      tone: "negative",
      title: `You spent ${cur} ${savingsSpendTotal.toLocaleString("en-IN", { maximumFractionDigits: 0 })} from savings accounts`,
      text: `${savingsSpend.length} expense${savingsSpend.length === 1 ? "" : "s"} this month were paid directly out of savings — consider moving money to a spending account first.`,
    });
  }

  // 6. Largest single expense this month.
  if (monthExpenses.length > 0) {
    const largest = monthExpenses.reduce((a, b) => (a.amount > b.amount ? a : b));
    insights.push({
      id: "largest-expense",
      icon: "Receipt",
      tone: "neutral",
      title: `Largest expense: ${cur} ${largest.amount.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`,
      text: `${Math.round(safeDiv(largest.amount, Math.max(1, totalMonthExpenses)) * 100)}% of this month's total spending.`,
    });
  }

  return NextResponse.json(
    { insights },
    { headers: { "Cache-Control": "no-store" } }
  );
}
