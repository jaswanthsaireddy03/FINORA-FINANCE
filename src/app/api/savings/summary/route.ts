import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, unauthorizedResponse, userExists } from "@/lib/auth";
import { computeBalances, computeSavingsFlows, isSavingsAccount, loadMovements, totalSavings } from "@/lib/accounts";
import { notifySavingsDrop } from "@/lib/alerts";
import { ensureSettings } from "@/lib/seed";
import { addMonths, daysInMonth, formatDayLabel, monthLabel, monthRange, monthKey, round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const MONTH_RE = /^\d{4}-\d{2}$/;

// GET /api/savings/summary?month=YYYY-MM — the Savings Overview data source:
// summary cards, month-over-month context and every analytics series. All
// values are computed from actual records (never fake data).
export async function GET(req: NextRequest) {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const monthParam = req.nextUrl.searchParams.get("month") ?? "";
  const month = MONTH_RE.test(monthParam) ? monthParam : monthKey(new Date());

  const dropKey = `savdrop-${userId}-${month}`;
  const [exists, rows, settings, existingDrop] = await Promise.all([
    userExists(userId),
    loadMovements(userId),
    ensureSettings(userId),
    db.notification.findUnique({ where: { key: dropKey }, select: { id: true } }),
  ]);
  if (!exists) return unauthorizedResponse();

  const balances = computeBalances(rows);
  const savingsIds = new Set(rows.accounts.filter(isSavingsAccount).map((a) => a.id));

  // ---- Summary cards ----
  const totalSavingsNow = totalSavings(rows, balances);
  const savingsAccountsCount = savingsIds.size;

  const curRange = monthRange(month);
  const prevMonthKey = addMonths(month, -1);
  const prevRange = monthRange(prevMonthKey);

  const curFlows = computeSavingsFlows(rows, curRange.from, curRange.to);
  const prevFlows = computeSavingsFlows(rows, prevRange.from, prevRange.to);

  // Balance of savings accounts as of the start of the month (for the
  // savings-decrease alert and month context).
  const startBalances = computeBalances(rows, { before: curRange.from });
  const monthStartSavings = rows.accounts
    .filter(isSavingsAccount)
    .reduce((s, a) => round2(s + (startBalances.get(a.id)?.balance ?? 0)), 0);

  // ---- Savings-drop alert (Module 6: significant savings decrease) ----
  if (!existingDrop && monthStartSavings > 0) {
    const drop = monthStartSavings - totalSavingsNow;
    const pctDrop = (drop / monthStartSavings) * 100;
    if (drop > 0 && pctDrop >= settings.savingsDropPercent) {
      await notifySavingsDrop(userId, month, pctDrop, drop, settings.currency);
    }
  }

  // ---- Daily series for the selected month ----
  const days = daysInMonth(month);
  const daily: { date: string; label: string; deposits: number; withdrawals: number }[] = [];
  for (let day = 1; day <= days; day++) {
    const [y, m] = month.split("-").map(Number);
    const dateStr = `${month}-${String(day).padStart(2, "0")}`;
    daily.push({
      date: dateStr,
      label: formatDayLabel(dateStr),
      deposits: round2(curFlows.inflowByDay.get(dateStr) ?? 0),
      withdrawals: round2(curFlows.outflowByDay.get(dateStr) ?? 0),
    });
  }

  // ---- Monthly series: last 12 months (flows + end-of-month savings balance) ----
  const monthly: { month: string; label: string; deposits: number; withdrawals: number; net: number; endBalance: number }[] = [];
  for (let i = 11; i >= 0; i--) {
    const key = addMonths(month, -i);
    const { from, to } = monthRange(key);
    const flows = computeSavingsFlows(rows, from, to);
    const endBalances = computeBalances(rows, { before: to });
    const endBalance = rows.accounts
      .filter(isSavingsAccount)
      .reduce((s, a) => round2(s + (endBalances.get(a.id)?.balance ?? 0)), 0);
    monthly.push({
      month: key,
      label: monthLabel(key),
      deposits: flows.inflow,
      withdrawals: flows.outflow,
      net: round2(flows.inflow - flows.outflow),
      endBalance,
    });
  }

  // ---- Yearly series (every year with any savings flow + current year) ----
  const perYear = new Map<number, { deposits: number; withdrawals: number }>();
  const addYear = (y: number, kind: "d" | "w", amt: number) => {
    let e = perYear.get(y);
    if (!e) {
      e = { deposits: 0, withdrawals: 0 };
      perYear.set(y, e);
    }
    if (kind === "d") e.deposits = round2(e.deposits + amt);
    else e.withdrawals = round2(e.withdrawals + amt);
  };
  for (const t of rows.transfers) {
    if (t.status !== "COMPLETED") continue;
    if (savingsIds.has(t.toAccountId)) addYear(t.date.getUTCFullYear(), "d", t.amount);
    if (savingsIds.has(t.fromAccountId)) addYear(t.date.getUTCFullYear(), "w", t.amount);
  }
  for (const s of rows.savingsTxs) {
    const y = s.date.getUTCFullYear();
    if (savingsIds.has(s.accountId)) addYear(y, s.type === "DEPOSIT" ? "d" : "w", s.amount);
    if (s.counterAccountId && savingsIds.has(s.counterAccountId)) addYear(y, s.type === "DEPOSIT" ? "w" : "d", s.amount);
  }
  for (const t of rows.txs) {
    if (!t.accountId || !savingsIds.has(t.accountId)) continue;
    // Savings-source rule: transactions sourced from a savings-marked account
    // (both income received into savings and savings-sourced expenses) credit
    // the account, so both count as savings deposits here.
    addYear(t.date.getUTCFullYear(), "d", t.amount);
  }
  const currentYear = new Date().getUTCFullYear();
  if (!perYear.has(currentYear)) perYear.set(currentYear, { deposits: 0, withdrawals: 0 });
  const yearly = Array.from(perYear.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([year, v]) => ({ year, deposits: v.deposits, withdrawals: v.withdrawals, net: round2(v.deposits - v.withdrawals) }));

  // ---- Per-account distribution (current balance + this-month flows) ----
  const acctMonth = new Map<string, { deposits: number; withdrawals: number }>();
  const bumpAcct = (id: string, kind: "d" | "w", amt: number) => {
    if (!savingsIds.has(id)) return;
    let e = acctMonth.get(id);
    if (!e) {
      e = { deposits: 0, withdrawals: 0 };
      acctMonth.set(id, e);
    }
    if (kind === "d") e.deposits = round2(e.deposits + amt);
    else e.withdrawals = round2(e.withdrawals + amt);
  };
  const inMonth = (d: Date) => d >= curRange.from && d <= curRange.to;
  for (const t of rows.transfers) {
    if (t.status !== "COMPLETED" || !inMonth(t.date)) continue;
    bumpAcct(t.toAccountId, "d", t.amount);
    bumpAcct(t.fromAccountId, "w", t.amount);
  }
  for (const s of rows.savingsTxs) {
    if (!inMonth(s.date)) continue;
    bumpAcct(s.accountId, s.type === "DEPOSIT" ? "d" : "w", s.amount);
    if (s.counterAccountId) bumpAcct(s.counterAccountId, s.type === "DEPOSIT" ? "w" : "d", s.amount);
  }
  for (const t of rows.txs) {
    if (!t.accountId || !inMonth(t.date)) continue;
    // Savings-source rule: savings-sourced transactions always ADD to savings
    // (income and savings-sourced expenses both credit the account).
    bumpAcct(t.accountId, "d", t.amount);
  }

  const byAccount = rows.accounts
    .filter(isSavingsAccount)
    .map((a) => ({
      id: a.id,
      name: a.name,
      balance: balances.get(a.id)?.balance ?? 0,
      deposits: acctMonth.get(a.id)?.deposits ?? 0,
      withdrawals: acctMonth.get(a.id)?.withdrawals ?? 0,
    }))
    .sort((a, b) => b.balance - a.balance);

  return NextResponse.json(
    {
      month,
      totalSavings: totalSavingsNow,
      addedThisMonth: curFlows.inflow,
      withdrawalsThisMonth: curFlows.outflow,
      netGrowthThisMonth: round2(curFlows.inflow - curFlows.outflow),
      savingsAccountsCount,
      monthStartSavings,
      prevMonth: { added: prevFlows.inflow, withdrawals: prevFlows.outflow, net: round2(prevFlows.inflow - prevFlows.outflow) },
      daily,
      monthly,
      yearly,
      byAccount,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
