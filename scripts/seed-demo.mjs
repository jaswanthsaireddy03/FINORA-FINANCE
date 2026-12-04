#!/usr/bin/env node
/**
 * FINORA — Admin demo-data seeder (repeatable, isolated, consistency-checked)
 * =====================================================================
 *
 * WHAT IT DOES
 *   Populates ONLY the admin account (admin@yoca.app) with three months of
 *   realistic financial data (two full previous months + the current month
 *   up to today). The window is derived from the current date at run time.
 *
 * DEMO FLAG / SEED IDENTIFIER
 *   Every record inserted here has an id prefixed with "demo-" (and
 *   transactions additionally carry clientToken = their demo id). This makes
 *   demo records identifiable, safely removable and prevents duplicates.
 *
 * COMMANDS
 *   node scripts/seed-demo.js           seed if no demo data exists yet
 *   node scripts/seed-demo.js --force   delete existing DEMO records and reseed
 *   node scripts/seed-demo.js --prune   delete DEMO records only (restores the
 *                                       pre-demo opening balance)
 *
 * SAFETY
 *   · Every query is scoped to the admin user id — other users are never read
 *     or written.
 *   · Records NOT created by this seeder are never deleted or modified.
 *   · Balances are never stored: the app derives them from movements, so this
 *     script only inserts movement/definition records and the app's own rules
 *     (lib/accounts.ts, api/summary, lib/budget.ts) compute every figure.
 *
 * ACCOUNTING RULES RESPECTED (same as the app)
 *   · Account balance = opening + credits − debits.
 *   · INCOME into a savings-marked account credits it AND is excluded from the
 *     spendable pool (savings-sourced income).
 *   · EXPENSE sourced from a savings-marked account CREDITS that account
 *     (savings-source rule) while counting as an expense in totals.
 *   · Savings deposits with a counter account are internal transfers; external
 *     deposits are new tracked money.
 *   · Transfers are neither income nor expense.
 *   · Goal contributions are pure earmarks — they never touch balances.
 *   · Recurrings/bills get FUTURE next dates so the auto-processor never
 *     duplicates the seeded history.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const ADMIN_EMAIL = "admin@yoca.app";
const DEMO = "demo-";
const DEMO_OPENING_BALANCE = 15000;
const STATE_FILE = path.join(__dirname, ".demo-seed-state.json");

// ---------- small helpers ----------
const r2 = (n) => Math.round(n * 100) / 100;
const pad = (n) => String(n).padStart(2, "0");
const utc = (y, m, d) => new Date(Date.UTC(y, m, d));
const monthKey = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
const daysInMonthOf = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
const money = (n) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ---------- dynamic 3-month window ----------
const now = new Date();
const TODAY = utc(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
const M0 = utc(now.getUTCFullYear(), now.getUTCMonth() - 2, 1);
const M1 = utc(now.getUTCFullYear(), now.getUTCMonth() - 1, 1);
const M2 = utc(now.getUTCFullYear(), now.getUTCMonth(), 1);
const MONTHS = [M0, M1, M2];
const MN = MONTHS.map((m) => m.toLocaleString("en-US", { month: "long", timeZone: "UTC" })); // ["October","November","December"]
const dateOf = (mi, d) => utc(MONTHS[mi].getUTCFullYear(), MONTHS[mi].getUTCMonth(), d);
// an entry is seeded only when its day exists in the month AND (current month) is not in the future
const fits = (mi, d) => d <= daysInMonthOf(MONTHS[mi]) && (mi < 2 || d <= TODAY.getUTCDate());
// next/previous occurrence of a monthly day relative to today (for recurrings & bills)
const nextOcc = (day) => (TODAY.getUTCDate() >= day ? utc(M2.getUTCFullYear(), M2.getUTCMonth() + 1, day) : dateOf(2, day));
const prevOcc = (day) => (TODAY.getUTCDate() >= day ? dateOf(2, day) : dateOf(1, day));
const targetMonth = (n) => {
  const t = new Date(Date.UTC(TODAY.getUTCFullYear(), TODAY.getUTCMonth() + n, 1));
  return utc(t.getUTCFullYear(), t.getUTCMonth(), Math.min(TODAY.getUTCDate(), daysInMonthOf(t)));
};

// ---------- accounts ----------
const ACCOUNTS = [
  { key: "sbi", id: "demo-acct-sbi", name: "SBI Savings", bankName: "State Bank of India", type: "SAVINGS", purpose: "SAVINGS", last4: "4821", openingBalance: 50000, notes: "Primary long-term savings" },
  { key: "hdfc", id: "demo-acct-hdfc", name: "HDFC Savings", bankName: "HDFC Bank", type: "SAVINGS", purpose: "SAVINGS", last4: "7302", openingBalance: 20000, notes: "Second savings pocket" },
  { key: "icici", id: "demo-acct-icici", name: "ICICI Savings", bankName: "ICICI Bank", type: "SAVINGS", purpose: "EMERGENCY", last4: "9156", openingBalance: 35000, notes: "Emergency fund parking" },
  { key: "cash", id: "demo-acct-cash", name: "Cash Account", bankName: "", type: "CASH", purpose: "DAILY", last4: null, openingBalance: 4000, notes: "Wallet & petty cash" },
  { key: "salary", id: "demo-acct-salary", name: "Salary Account", bankName: "Axis Bank", type: "SALARY", purpose: "SALARY", last4: "6048", openingBalance: 8000, notes: "Salary credits and bills" },
];
const A = Object.fromEntries(ACCOUNTS.map((a) => [a.key, a.id]));
const SAVINGS_IDS = new Set([A.sbi, A.hdfc, A.icici]);

// ---------- income transactions ----------
// {M} is replaced with the month name; savings-source income = income whose
// account is savings-marked (grows savings, excluded from available balance).
const INCOME = [
  { mi: 0, d: 1, amt: 30000, cat: "Salary", acct: A.salary, desc: "{M} salary credit", notes: "Net salary after deductions" },
  { mi: 0, d: 14, amt: 8500, cat: "Freelancing", acct: A.salary, desc: "Website redesign project — milestone payment" },
  { mi: 0, d: 20, amt: 7500, cat: "Rental Income", acct: A.salary, desc: "Shop rent received — {M}" },
  { mi: 0, d: 31, amt: 612, cat: "Interest", acct: A.sbi, desc: "Savings account interest — {M}", notes: "Credited straight into SBI Savings" },
  { mi: 1, d: 1, amt: 30000, cat: "Salary", acct: A.salary, desc: "{M} salary credit", notes: "Net salary after deductions" },
  { mi: 1, d: 9, amt: 14000, cat: "Freelancing", acct: A.salary, desc: "Logo & branding freelance project" },
  { mi: 1, d: 14, amt: 2500, cat: "Gifts", acct: A.cash, desc: "Birthday gift from uncle", notes: "Kept as cash" },
  { mi: 1, d: 21, amt: 1850, cat: "Investments", acct: A.salary, desc: "Mutual fund dividend payout" },
  { mi: 1, d: 30, amt: 625, cat: "Interest", acct: A.sbi, desc: "Savings account interest — {M}", notes: "Credited straight into SBI Savings" },
  { mi: 2, d: 1, amt: 30000, cat: "Salary", acct: A.salary, desc: "{M} salary credit", notes: "Net salary after deductions" },
  { mi: 2, d: 3, amt: 6500, cat: "Freelancing", acct: A.salary, desc: "Freelance blog-writing payment" },
];

// ---------- expense transactions ----------
// Expenses sourced from savings-marked accounts (ss: true) credit those
// accounts per the savings-source rule — they still count as expenses.
const EXPENSES = [
  // ---- month 0 ----
  { mi: 0, d: 2, amt: 2350, cat: "Groceries", acct: A.cash, desc: "Monthly grocery stock — BigBasket" },
  { mi: 0, d: 3, amt: 11000, cat: "Rent", acct: A.salary, desc: "Monthly house rent — {M}" },
  { mi: 0, d: 4, amt: 320, cat: "Food & Dining", acct: A.cash, desc: "Swiggy dinner" },
  { mi: 0, d: 5, amt: 4200, cat: "EMI & Loans", acct: A.salary, desc: "Bike loan EMI — {M}" },
  { mi: 0, d: 6, amt: 780, cat: "Transportation", acct: A.cash, desc: "Petrol top-up" },
  { mi: 0, d: 7, amt: 799, cat: "Internet & Mobile", acct: A.salary, desc: "ACT broadband bill — {M}" },
  { mi: 0, d: 8, amt: 299, cat: "Internet & Mobile", acct: A.cash, desc: "Jio prepaid recharge" },
  { mi: 0, d: 9, amt: 640, cat: "Groceries", acct: A.cash, desc: "Vegetables & fruits — local market" },
  { mi: 0, d: 9, amt: 2150, cat: "Insurance", acct: A.salary, desc: "Health insurance premium — {M}" },
  { mi: 0, d: 11, amt: 185, cat: "Food & Dining", acct: A.cash, desc: "Chai & evening snacks" },
  { mi: 0, d: 12, amt: 1250, cat: "Healthcare", acct: A.salary, desc: "Dental checkup & cleaning" },
  { mi: 0, d: 13, amt: 145, cat: "Transportation", acct: A.cash, desc: "Metro card recharge" },
  { mi: 0, d: 15, amt: 1340, cat: "Electricity", acct: A.salary, desc: "Electricity bill — {M}" },
  { mi: 0, d: 16, amt: 380, cat: "Water Bills", acct: A.cash, desc: "Water bill — {M}" },
  { mi: 0, d: 17, amt: 540, cat: "Food & Dining", acct: A.cash, desc: "Dinner with friends" },
  { mi: 0, d: 18, amt: 4500, cat: "Shopping", acct: A.salary, desc: "Amazon Great Indian Festival haul" },
  { mi: 0, d: 19, amt: 350, cat: "Personal Care", acct: A.cash, desc: "Haircut & grooming" },
  { mi: 0, d: 21, amt: 980, cat: "Groceries", acct: A.cash, desc: "Grocery run — DMart" },
  { mi: 0, d: 21, amt: 1499, cat: "Education", acct: A.salary, desc: "Udemy course — Advanced Excel" },
  { mi: 0, d: 23, amt: 860, cat: "Entertainment", acct: A.salary, desc: "Weekend movie & snacks" },
  { mi: 0, d: 24, amt: 620, cat: "Transportation", acct: A.cash, desc: "Ola cab ride" },
  { mi: 0, d: 25, amt: 2500, cat: "Family Expenses", acct: A.salary, desc: "Sent to parents — {M}" },
  { mi: 0, d: 26, amt: 275, cat: "Food & Dining", acct: A.cash, desc: "Zomato lunch" },
  { mi: 0, d: 26, amt: 2500, cat: "Healthcare", acct: A.hdfc, desc: "Medical emergency — paid from HDFC savings", ss: true },
  { mi: 0, d: 28, amt: 649, cat: "Subscriptions", acct: A.salary, desc: "Netflix subscription" },
  { mi: 0, d: 28, amt: 119, cat: "Subscriptions", acct: A.cash, desc: "Spotify Premium" },
  { mi: 0, d: 30, amt: 220, cat: "Other Expenses", acct: A.cash, desc: "Stationery & printouts" },
  // ---- month 1 ----
  { mi: 1, d: 2, amt: 2100, cat: "Groceries", acct: A.cash, desc: "Monthly grocery stock — BigBasket" },
  { mi: 1, d: 3, amt: 11000, cat: "Rent", acct: A.salary, desc: "Monthly house rent — {M}" },
  { mi: 1, d: 4, amt: 280, cat: "Food & Dining", acct: A.cash, desc: "Swiggy dinner" },
  { mi: 1, d: 5, amt: 4200, cat: "EMI & Loans", acct: A.salary, desc: "Bike loan EMI — {M}" },
  { mi: 1, d: 5, amt: 640, cat: "Transportation", acct: A.cash, desc: "Petrol top-up" },
  { mi: 1, d: 7, amt: 799, cat: "Internet & Mobile", acct: A.salary, desc: "ACT broadband bill — {M}" },
  { mi: 1, d: 8, amt: 299, cat: "Internet & Mobile", acct: A.cash, desc: "Jio prepaid recharge" },
  { mi: 1, d: 8, amt: 3200, cat: "Healthcare", acct: A.icici, desc: "Emergency dental treatment — ICICI emergency fund", ss: true },
  { mi: 1, d: 9, amt: 2150, cat: "Insurance", acct: A.salary, desc: "Health insurance premium — {M}" },
  { mi: 1, d: 10, amt: 720, cat: "Groceries", acct: A.cash, desc: "Vegetables & fruits" },
  { mi: 1, d: 12, amt: 5800, cat: "Travel", acct: A.salary, desc: "Diwali trip — Coorg weekend" },
  { mi: 1, d: 13, amt: 460, cat: "Food & Dining", acct: A.cash, desc: "Dinner with colleagues" },
  { mi: 1, d: 14, amt: 145, cat: "Transportation", acct: A.cash, desc: "Metro card recharge" },
  { mi: 1, d: 15, amt: 1180, cat: "Electricity", acct: A.salary, desc: "Electricity bill — {M}" },
  { mi: 1, d: 16, amt: 410, cat: "Water Bills", acct: A.cash, desc: "Water bill — {M}" },
  { mi: 1, d: 17, amt: 480, cat: "Healthcare", acct: A.salary, desc: "Medicines & supplements" },
  { mi: 1, d: 18, amt: 195, cat: "Food & Dining", acct: A.cash, desc: "Street food — chaat" },
  { mi: 1, d: 19, amt: 890, cat: "Groceries", acct: A.cash, desc: "Grocery run — DMart" },
  { mi: 1, d: 20, amt: 540, cat: "Entertainment", acct: A.salary, desc: "Movie night" },
  { mi: 1, d: 22, amt: 580, cat: "Transportation", acct: A.cash, desc: "Cab ride — Diwali shopping" },
  { mi: 1, d: 23, amt: 420, cat: "Personal Care", acct: A.cash, desc: "Salon & skincare" },
  { mi: 1, d: 25, amt: 2000, cat: "Family Expenses", acct: A.salary, desc: "Sent to parents — {M}" },
  { mi: 1, d: 26, amt: 350, cat: "Other Expenses", acct: A.cash, desc: "Stationery & misc" },
  { mi: 1, d: 27, amt: 380, cat: "Food & Dining", acct: A.cash, desc: "Zomato order" },
  { mi: 1, d: 28, amt: 649, cat: "Subscriptions", acct: A.salary, desc: "Netflix subscription" },
  { mi: 1, d: 28, amt: 119, cat: "Subscriptions", acct: A.cash, desc: "Spotify Premium" },
  { mi: 1, d: 28, amt: 240, cat: "Entertainment", acct: A.cash, desc: "OTT movie rental" },
  { mi: 1, d: 30, amt: 2400, cat: "Shopping", acct: A.salary, desc: "Winter shopping — H&M & Decathlon" },
  // ---- month 2 (current, up to today) ----
  { mi: 2, d: 1, amt: 240, cat: "Food & Dining", acct: A.cash, desc: "Swiggy dinner" },
  { mi: 2, d: 2, amt: 1850, cat: "Groceries", acct: A.cash, desc: "Monthly grocery stock — BigBasket" },
  { mi: 2, d: 2, amt: 340, cat: "Healthcare", acct: A.salary, desc: "Pharmacy — cold medicine" },
  { mi: 2, d: 2, amt: 1500, cat: "Shopping", acct: A.sbi, desc: "Winter jacket — from SBI savings", ss: true },
  { mi: 2, d: 3, amt: 11000, cat: "Rent", acct: A.salary, desc: "Monthly house rent — {M}" },
  { mi: 2, d: 3, amt: 310, cat: "Food & Dining", acct: A.cash, desc: "Team lunch" },
  { mi: 2, d: 4, amt: 620, cat: "Transportation", acct: A.cash, desc: "Petrol top-up" },
  { mi: 2, d: 4, amt: 119, cat: "Subscriptions", acct: A.cash, desc: "Spotify Premium — {M}" },
];

// ---------- savings module entries ----------
const SAVINGS_TXS = [
  { mi: 0, d: 5, type: "DEPOSIT", amt: 6000, acct: A.sbi, counter: A.salary, desc: "Monthly salary savings — {M}" },
  { mi: 0, d: 16, type: "WITHDRAWAL", amt: 4000, acct: A.hdfc, counter: A.salary, desc: "Funds moved back for festival shopping" },
  { mi: 0, d: 20, type: "DEPOSIT", amt: 2500, acct: A.sbi, counter: A.salary, desc: "Extra savings from freelance income" },
  { mi: 1, d: 5, type: "DEPOSIT", amt: 6000, acct: A.sbi, counter: A.salary, desc: "Monthly salary savings — {M}" },
  { mi: 1, d: 18, type: "DEPOSIT", amt: 3000, acct: A.sbi, counter: A.salary, desc: "Extra savings — good freelance month" },
  { mi: 1, d: 25, type: "WITHDRAWAL", amt: 2500, acct: A.hdfc, counter: A.cash, desc: "Diwali shopping cash from HDFC" },
  { mi: 2, d: 3, type: "DEPOSIT", amt: 6000, acct: A.sbi, counter: A.salary, desc: "Monthly salary savings — {M}" },
];

// ---------- account-to-account transfers (neither income nor expense) ----------
// ATM top-ups land on the 1st (right after salary) so cash never runs dry;
// December's lands today (a low-cash moment just before it is intentional).
const TRANSFERS = [
  { mi: 0, d: 1, amt: 5000, from: A.salary, to: A.cash, desc: "ATM cash withdrawal — {M}" },
  { mi: 0, d: 22, amt: 5000, from: A.salary, to: A.hdfc, desc: "Monthly savings transfer — HDFC" },
  { mi: 1, d: 1, amt: 5000, from: A.salary, to: A.cash, desc: "ATM cash withdrawal — {M}" },
  { mi: 1, d: 22, amt: 5000, from: A.salary, to: A.hdfc, desc: "Monthly savings transfer — HDFC" },
  { mi: 2, d: 4, amt: 5000, from: A.salary, to: A.cash, desc: "ATM cash withdrawal — {M}" },
];

// ---------- budgets (limits per month; spending is derived by the app) ----------
const BUDGETS = [
  { mi: 0, limit: 45000 },
  { mi: 1, limit: 40000 },
  { mi: 2, limit: 32000 },
];
// Category budgets: mix of under / nearly exhausted / exceeded utilisation.
const CATEGORY_BUDGETS = [
  { mi: 0, cat: "Rent", limit: 11500 },
  { mi: 0, cat: "Groceries", limit: 4200 },
  { mi: 0, cat: "Food & Dining", limit: 1500 },
  { mi: 0, cat: "Shopping", limit: 5000 },
  { mi: 0, cat: "Subscriptions", limit: 800 },
  { mi: 0, cat: "Entertainment", limit: 1200 },
  { mi: 1, cat: "Rent", limit: 11500 },
  { mi: 1, cat: "Shopping", limit: 2000 },
  { mi: 1, cat: "Travel", limit: 5000 },
  { mi: 1, cat: "Food & Dining", limit: 1500 },
  { mi: 1, cat: "Groceries", limit: 4200 },
  { mi: 1, cat: "Entertainment", limit: 800 },
  { mi: 1, cat: "Transportation", limit: 1500 },
  { mi: 2, cat: "Rent", limit: 11500 },
  { mi: 2, cat: "Groceries", limit: 2500 },
  { mi: 2, cat: "Food & Dining", limit: 1000 },
  { mi: 2, cat: "Transportation", limit: 1500 },
];

// ---------- goals (contributions are earmarks only — never touch balances) ----------
const GOALS = [
  {
    id: "demo-goal-emergency", key: "emergency", name: "Emergency Fund", target: 60000, inMonths: 14, account: A.icici,
    description: "Six months of essential expenses parked in ICICI.",
    contributions: [
      { mi: 0, d: 5, amt: 5000, notes: "October allocation" },
      { mi: 1, d: 5, amt: 5000, notes: "November allocation" },
      { mi: 2, d: 3, amt: 5000, notes: "December allocation" },
    ],
  },
  {
    id: "demo-goal-bike", key: "bike", name: "Bike Purchase", target: 120000, inMonths: 7, account: A.sbi,
    description: "Down payment for the new Honda SP160.",
    contributions: [
      { mi: 0, d: 20, amt: 4000, notes: "October allocation" },
      { mi: 1, d: 18, amt: 3500, notes: "November allocation" },
      { mi: 2, d: 3, amt: 2000, notes: "December allocation" },
    ],
  },
  {
    id: "demo-goal-vacation", key: "vacation", name: "Vacation — Goa", target: 40000, inMonths: 4, account: A.hdfc,
    description: "Goa trip with friends — flights and stay.",
    contributions: [
      { mi: 0, d: 22, amt: 3000, notes: "October allocation" },
      { mi: 1, d: 22, amt: 3000, notes: "November allocation" },
      { mi: 2, d: 2, amt: 2000, notes: "December allocation" },
    ],
  },
  {
    id: "demo-goal-personal", key: "personal", name: "Personal Savings", target: 50000, inMonths: 10, account: null,
    description: "Flexible no-strings savings buffer.",
    contributions: [
      { mi: 1, d: 5, amt: 2000, notes: "November allocation" },
      { mi: 2, d: 3, amt: 2000, notes: "December allocation" },
    ],
  },
];

// ---------- recurring definitions (next run dates are in the FUTURE so the
// auto-processor never duplicates the seeded history) ----------
const RECURRINGS = [
  { id: "demo-rec-salary", type: "INCOME", amt: 30000, cat: "Salary", day: 1, desc: "Monthly salary credit", notes: "Credited on the 1st of every month" },
  { id: "demo-rec-rent", type: "EXPENSE", amt: 11000, cat: "Rent", day: 3, desc: "Monthly house rent", notes: "Auto-debited from Salary Account" },
  { id: "demo-rec-emi", type: "EXPENSE", amt: 4200, cat: "EMI & Loans", day: 5, desc: "Bike loan EMI", notes: "Auto-debit from Salary Account" },
  { id: "demo-rec-broadband", type: "EXPENSE", amt: 799, cat: "Internet & Mobile", day: 7, desc: "ACT broadband bill", notes: "Auto-debit from Salary Account" },
  { id: "demo-rec-electricity", type: "EXPENSE", amt: 1300, cat: "Electricity", day: 15, desc: "Electricity bill", notes: "Paid from Salary Account" },
];

// ---------- bills & reminders (due dates in the future = reminders ahead) ----------
const BILLS = [
  { id: "demo-bill-emi", name: "Bike Loan EMI", amt: 4200, day: 5, account: A.salary, notes: "HDFC two-wheeler loan" },
  { id: "demo-bill-broadband", name: "ACT Broadband", amt: 799, day: 7, account: A.salary, notes: "Fiber broadband" },
  { id: "demo-bill-mobile", name: "Mobile Bill — Jio", amt: 299, day: 8, account: A.cash, notes: "Prepaid recharge" },
  { id: "demo-bill-electricity", name: "Electricity Bill", amt: 1300, day: 15, account: A.salary, notes: "State electricity board" },
];

// ---------- net-worth items (outside tracked bank accounts — no double count) ----------
const NET_WORTH = [
  { id: "demo-nw-1", kind: "ASSET", category: "INVESTMENT", name: "PPF Account", amt: 85000, notes: "Public provident fund — matures 2031" },
  { id: "demo-nw-2", kind: "ASSET", category: "INVESTMENT", name: "Equity Mutual Funds", amt: 42500, notes: "SIP portfolio (outside bank accounts)" },
  { id: "demo-nw-3", kind: "LIABILITY", category: "LOAN", name: "Bike Loan Outstanding", amt: 38000, notes: "Remaining principal — 9 EMIs left" },
];

// =====================================================================
// Build the concrete record sets (respecting the dynamic window)
// =====================================================================
const fmtDesc = (t, mi) => t.replaceAll("{M}", MN[mi]);

function buildTransactions() {
  const txs = [];
  INCOME.forEach((t, i) => {
    if (!fits(t.mi, t.d)) return;
    txs.push({ id: `demo-tx-i${pad(i + 1)}`, type: "INCOME", amt: t.amt, cat: t.cat, acct: t.acct, date: dateOf(t.mi, t.d), desc: fmtDesc(t.desc, t.mi), notes: t.notes || null });
  });
  EXPENSES.forEach((t, i) => {
    if (!fits(t.mi, t.d)) return;
    txs.push({ id: `demo-tx-e${pad(i + 1)}`, type: "EXPENSE", amt: t.amt, cat: t.cat, acct: t.acct, date: dateOf(t.mi, t.d), desc: fmtDesc(t.desc, t.mi), notes: t.notes || null, ss: !!t.ss });
  });
  return txs;
}
function buildSavings() {
  return SAVINGS_TXS.filter((s) => fits(s.mi, s.d)).map((s, i) => ({
    id: `demo-sav-${i + 1}`, type: s.type, amt: s.amt, acct: s.acct, counter: s.counter || null,
    date: dateOf(s.mi, s.d), desc: fmtDesc(s.desc, s.mi),
  }));
}
function buildTransfers() {
  return TRANSFERS.filter((t) => fits(t.mi, t.d)).map((t, i) => ({
    id: `demo-trf-${i + 1}`, amt: t.amt, from: t.from, to: t.to, date: dateOf(t.mi, t.d), desc: fmtDesc(t.desc, t.mi),
  }));
}
function buildGoalTxs() {
  const out = [];
  let n = 0;
  for (const g of GOALS) {
    for (const c of g.contributions) {
      if (!fits(c.mi, c.d)) continue;
      out.push({ id: `demo-gtx-${++n}`, goalId: g.id, amt: c.amt, date: dateOf(c.mi, c.d), notes: c.notes });
    }
  }
  return out;
}

// =====================================================================
// Reconciliation engine — mirrors lib/accounts.ts computeBalances +
// api/summary formulas so the printed report is what the app will show.
// =====================================================================
function reconcile(txs, savTxs, transfers, goalTxs) {
  const bal = new Map(ACCOUNTS.map((a) => [a.id, { credits: 0, debits: 0, balance: a.openingBalance }]));
  const credit = (id, amt) => { const e = bal.get(id); if (e) { e.credits = r2(e.credits + amt); e.balance = r2(e.balance + amt); } };
  const debit = (id, amt) => { const e = bal.get(id); if (e) { e.debits = r2(e.debits + amt); e.balance = r2(e.balance - amt); } };

  for (const t of txs) {
    if (t.type === "INCOME") credit(t.acct, t.amt);
    else if (SAVINGS_IDS.has(t.acct)) credit(t.acct, t.amt); // savings-source rule
    else debit(t.acct, t.amt);
  }
  for (const s of savTxs) {
    if (s.type === "DEPOSIT") { credit(s.acct, s.amt); if (s.counter) debit(s.counter, s.amt); }
    else { debit(s.acct, s.amt); if (s.counter) credit(s.counter, s.amt); }
  }
  for (const t of transfers) { debit(t.from, t.amt); credit(t.to, t.amt); }

  // monthly stats
  const monthly = MONTHS.map((m, mi) => {
    const monthTxs = txs.filter((t) => t.date.getUTCFullYear() === m.getUTCFullYear() && t.date.getUTCMonth() === m.getUTCMonth());
    const income = r2(monthTxs.filter((t) => t.type === "INCOME").reduce((s, t) => s + t.amt, 0));
    const expenses = r2(monthTxs.filter((t) => t.type === "EXPENSE").reduce((s, t) => s + t.amt, 0));
    // savings added (inflow) per the Savings module classification
    let added = 0;
    for (const t of monthTxs) if (SAVINGS_IDS.has(t.acct)) added = r2(added + t.amt); // income into savings + savings-source expenses
    for (const s of savTxs) if (s.date.getUTCMonth() === m.getUTCMonth() && s.date.getUTCFullYear() === m.getUTCFullYear() && s.type === "DEPOSIT" && SAVINGS_IDS.has(s.acct)) added = r2(added + s.amt);
    for (const t of transfers) if (t.date.getUTCMonth() === m.getUTCMonth() && t.date.getUTCFullYear() === m.getUTCFullYear() && SAVINGS_IDS.has(t.to)) added = r2(added + t.amt);
    return { month: monthKey(m), income, expenses, added, txCount: monthTxs.length };
  });

  const totalIncome = r2(monthly.reduce((s, m) => s + m.income, 0));
  const totalExpenses = r2(monthly.reduce((s, m) => s + m.expenses, 0));
  const savingsSourcedIncome = r2(txs.filter((t) => t.type === "INCOME" && SAVINGS_IDS.has(t.acct)).reduce((s, t) => s + t.amt, 0));
  const totalSavings = r2([...SAVINGS_IDS].reduce((s, id) => s + (bal.get(id)?.balance ?? 0), 0));
  const available = r2(DEMO_OPENING_BALANCE + totalIncome - totalExpenses - savingsSourcedIncome);

  // per-DAY balance fold for every account (day granularity — the app has no
  // intraday ordering). Powers the trough assertion + low-balance notice.
  const dayMoves = new Map(); // "YYYY-MM-DD|accountId" -> net delta
  const addMove = (id, d, amt) => {
    const k = `${d.toISOString().slice(0, 10)}|${id}`;
    dayMoves.set(k, r2((dayMoves.get(k) ?? 0) + amt));
  };
  for (const t of txs) addMove(t.acct, t.date, t.type === "INCOME" ? t.amt : SAVINGS_IDS.has(t.acct) ? t.amt : -t.amt);
  for (const s of savTxs) {
    addMove(s.acct, s.date, s.type === "DEPOSIT" ? s.amt : -s.amt);
    if (s.counter) addMove(s.counter, s.date, s.type === "DEPOSIT" ? -s.amt : s.amt);
  }
  for (const t of transfers) { addMove(t.from, t.date, -t.amt); addMove(t.to, t.date, t.amt); }
  const troughs = new Map(ACCOUNTS.map((a) => [a.id, { v: a.openingBalance, d: null }]));
  for (const a of ACCOUNTS) {
    let bal = a.openingBalance;
    const keys = [...dayMoves.keys()].filter((k) => k.endsWith(`|${a.id}`)).sort();
    for (const k of keys) {
      bal = r2(bal + dayMoves.get(k));
      const tr = troughs.get(a.id);
      if (bal < tr.v) troughs.set(a.id, { v: bal, d: new Date(`${k.split("|")[0]}T00:00:00.000Z`) });
    }
  }
  const cashLow = troughs.get(A.cash);

  return { bal, monthly, totalIncome, totalExpenses, savingsSourcedIncome, totalSavings, available, cashLow, troughs, goalTxs };
}

// =====================================================================
// Main
// =====================================================================
async function main() {
  const force = process.argv.includes("--force");
  const prune = process.argv.includes("--prune");

  const admin = await db.user.findUnique({ where: { email: ADMIN_EMAIL } });
  if (!admin) throw new Error(`Admin user ${ADMIN_EMAIL} not found.`);
  const uid = admin.id;

  // ---- demo-record detection / cleanup ----
  const [demoTxs, demoAccounts] = await Promise.all([
    db.transaction.count({ where: { userId: uid, id: { startsWith: DEMO } } }),
    db.bankAccount.count({ where: { userId: uid, id: { startsWith: DEMO } } }),
  ]);
  const existingDemo = demoTxs + demoAccounts + (await db.notification.count({ where: { userId: uid, id: { startsWith: DEMO } } }));

  if (prune) {
    await deleteDemoData(uid);
    const state = readState();
    if (state && typeof state.originalOpeningBalance === "number") {
      await db.userSettings.update({ where: { userId: uid }, data: { openingBalance: state.originalOpeningBalance } });
      console.log(`Restored opening balance to ${money(state.originalOpeningBalance)}.`);
    }
    try { fs.unlinkSync(STATE_FILE); } catch {}
    console.log("Demo data pruned. No non-demo records were touched.");
    return;
  }

  if (existingDemo > 0 && !force) {
    console.log(`Demo data already present for ${ADMIN_EMAIL} (${existingDemo} demo records).`);
    console.log("Nothing inserted (duplicate prevention). Use --force to regenerate or --prune to remove.");
    return;
  }
  if (existingDemo > 0 && force) {
    console.log(`--force: removing ${existingDemo} existing demo records…`);
    await deleteDemoData(uid);
  }

  // ---- category map (existing admin categories, never modified) ----
  const cats = await db.category.findMany({ where: { userId: uid }, select: { id: true, name: true, type: true } });
  const catId = (name, type) => {
    const c = cats.find((x) => x.name === name && x.type === type);
    if (!c) throw new Error(`Category "${name}" (${type}) not found for admin.`);
    return c.id;
  };

  // ---- build + reconcile BEFORE inserting ----
  const txs = buildTransactions();
  const savTxs = buildSavings();
  const transfers = buildTransfers();
  const goalTxs = buildGoalTxs();
  const rec = reconcile(txs, savTxs, transfers, goalTxs);

  // assertions — fail loudly rather than seed inconsistent data
  for (const a of ACCOUNTS) {
    const b = rec.bal.get(a.id).balance;
    const tr = rec.troughs.get(a.id);
    if (b < 0) throw new Error(`Consistency check failed: ${a.name} would end negative (${b}).`);
    if (tr.v < 0) throw new Error(`Consistency check failed: ${a.name} dips to ${tr.v} on ${tr.d ? tr.d.toISOString().slice(0, 10) : "?"} during the window.`);
  }
  for (const g of GOALS) {
    const sum = r2(goalTxs.filter((t) => t.goalId === g.id).reduce((s, t) => s + t.amt, 0));
    if (sum > g.target) throw new Error(`Consistency check failed: goal ${g.name} exceeds target.`);
  }
  const earmarked = r2(goalTxs.reduce((s, t) => s + t.amt, 0));
  if (earmarked > rec.totalSavings) throw new Error("Consistency check failed: goal earmarks exceed total savings.");

  // ---- notifications (values computed from the seeded records) ----
  const m1 = rec.monthly[1];
  const emiDue = nextOcc(5), broadbandDue = nextOcc(7);
  const NOTIFICATIONS = [
    { id: "demo-nf-1", key: "demo-nf-bill-emi", type: "BILL", isRead: false, at: dateOf(2, Math.max(1, TODAY.getUTCDate() - 1)), title: "Bike Loan EMI due soon", msg: `Your Bike Loan EMI of ${money(4200)} is due on ${emiDue.toISOString().slice(0, 10)} from Salary Account.` },
    { id: "demo-nf-2", key: "demo-nf-bill-broadband", type: "BILL", isRead: false, at: TODAY, title: "Broadband bill due soon", msg: `ACT Broadband bill of ${money(799)} is due on ${broadbandDue.toISOString().slice(0, 10)}.` },
    { id: "demo-nf-3", key: "demo-nf-budget-prev", type: "OVERSPEND", isRead: false, at: new Date(M1.getTime() + 29 * 86400000), title: `${MN[1]} budget exceeded`, msg: `You finished ${MN[1]} ${money(r2(m1.expenses - BUDGETS[1].limit))} over the ${money(BUDGETS[1].limit)} budget (${money(m1.expenses)} spent — ${((m1.expenses / BUDGETS[1].limit) * 100).toFixed(0)}%).` },
    { id: "demo-nf-4", key: "demo-nf-shopping-prev", type: "BUDGET", isRead: true, at: new Date(M1.getTime() + 29 * 86400000), title: "Shopping over budget", msg: `Shopping hit ${money(2400)} of the ${money(2000)} ${MN[1]} category budget (120%).` },
    { id: "demo-nf-5", key: "demo-nf-savings-prev", type: "SAVINGS", isRead: true, at: dateOf(2, 1), title: "Strong savings month", msg: `You added ${money(m1.added)} to savings in ${MN[1]}. Total savings: ${money(rec.totalSavings)}.` },
    // NOTE: no seeded monthly summary — the app auto-generates the previous
    // month's summary notification itself on the first dashboard load.
    { id: "demo-nf-7", key: "demo-nf-goal-emergency", type: "GOAL", isRead: false, at: dateOf(2, 3), title: "Emergency Fund milestone", msg: `Emergency Fund reached 25% — ${money(15000)} of the ${money(60000)} target.` },
    { id: "demo-nf-8", key: "demo-nf-low-cash", type: "LOW_BALANCE", isRead: true, at: rec.cashLow.d ?? dateOf(0, 30), title: "Cash balance low", msg: `Cash Account dipped to ${money(rec.cashLow.v)}. Consider an ATM withdrawal.` },
    { id: "demo-nf-9", key: "demo-nf-travel-large", type: "LARGE_EXPENSE", isRead: true, at: dateOf(1, 12), title: "Large expense recorded", msg: `Diwali trip — Coorg weekend: ${money(5800)} charged to Salary Account.` },
  ];

  // ---- insert everything ----
  await db.bankAccount.createMany({
    data: ACCOUNTS.map((a) => ({ id: a.id, userId: uid, name: a.name, bankName: a.bankName, type: a.type, last4: a.last4, openingBalance: a.openingBalance, purpose: a.purpose, allowOverdraft: false, status: "ACTIVE" })),
  });

  await db.transaction.createMany({
    data: txs.map((t) => ({
      id: t.id, userId: uid, type: t.type, amount: t.amt, description: t.desc, notes: t.notes,
      date: t.date, categoryId: catId(t.cat, t.type), accountId: t.acct, clientToken: t.id,
    })),
  });

  await db.savingsTransaction.createMany({
    data: savTxs.map((s) => ({
      id: s.id, userId: uid, accountId: s.acct, type: s.type, amount: s.amt, date: s.date,
      description: s.desc, sourceType: s.counter ? "INTERNAL" : "EXTERNAL", counterAccountId: s.counter,
    })),
  });

  await db.accountTransfer.createMany({
    data: transfers.map((t) => ({ id: t.id, userId: uid, fromAccountId: t.from, toAccountId: t.to, amount: t.amt, date: t.date, description: t.desc, status: "COMPLETED" })),
  });

  for (const b of BUDGETS) {
    const mk = monthKey(MONTHS[b.mi]);
    await db.budget.create({ data: { id: `demo-bud-${mk}`, userId: uid, month: mk, limit: b.limit } });
  }
  for (let i = 0; i < CATEGORY_BUDGETS.length; i++) {
    const cb = CATEGORY_BUDGETS[i];
    const mk = monthKey(MONTHS[cb.mi]);
    await db.categoryBudget.create({ data: { id: `demo-cb-${mk}-${pad(i + 1)}`, budgetId: `demo-bud-${mk}`, categoryId: catId(cb.cat, "EXPENSE"), limit: cb.limit } });
  }

  for (const g of GOALS) {
    const saved = r2(goalTxs.filter((t) => t.goalId === g.id).reduce((s, t) => s + t.amt, 0));
    await db.goal.create({
      data: { id: g.id, userId: uid, name: g.name, targetAmount: g.target, savedAmount: saved, targetDate: targetMonth(g.inMonths), description: g.description, accountId: g.account },
    });
  }
  await db.savingsGoalTransaction.createMany({
    data: goalTxs.map((t) => ({ id: t.id, userId: uid, goalId: t.goalId, type: "CONTRIBUTION", amount: t.amt, date: t.date, notes: t.notes })),
  });

  await db.recurring.createMany({
    data: RECURRINGS.map((r) => ({
      id: r.id, userId: uid, type: r.type, amount: r.amt, description: r.desc, notes: r.notes,
      categoryId: catId(r.cat, r.type), frequency: "MONTHLY", startDate: dateOf(0, Math.min(r.day, daysInMonthOf(M0))),
      nextRunDate: nextOcc(r.day), lastRunDate: prevOcc(r.day), isActive: true,
    })),
  });

  await db.recurringBill.createMany({
    data: BILLS.map((b) => ({
      id: b.id, userId: uid, name: b.name, amount: b.amt, dueDate: nextOcc(b.day), frequency: "MONTHLY",
      accountId: b.account, reminderDaysBefore: 2, notes: b.notes, lastPaidAt: prevOcc(b.day), isActive: true,
    })),
  });

  await db.netWorthItem.createMany({
    data: NET_WORTH.map((n) => ({ id: n.id, userId: uid, kind: n.kind, category: n.category, name: n.name, amount: n.amt, notes: n.notes })),
  });

  for (const n of NOTIFICATIONS) {
    await db.notification.create({
      data: { id: n.id, userId: uid, key: n.key, type: n.type, title: n.title, message: n.msg, isRead: n.isRead, createdAt: n.at },
    });
  }

  // ---- opening balance (recorded once so --prune can restore the original) ----
  const settings = await db.userSettings.findUnique({ where: { userId: uid } });
  const priorState = readState();
  const originalOpening = priorState && typeof priorState.originalOpeningBalance === "number"
    ? priorState.originalOpeningBalance
    : settings ? settings.openingBalance : 0;
  await db.userSettings.upsert({
    where: { userId: uid },
    update: { openingBalance: DEMO_OPENING_BALANCE },
    create: { userId: uid, openingBalance: DEMO_OPENING_BALANCE },
  });
  writeState({ originalOpeningBalance: originalOpening, seededAt: new Date().toISOString(), window: `${monthKey(MONTHS[0])} → ${TODAY.toISOString().slice(0, 10)}` });

  // ---- report ----
  console.log("\n================ FINORA DEMO SEED — ADMIN ONLY ================");
  console.log(`Admin:            ${ADMIN_EMAIL} (${uid})`);
  console.log(`Window:           ${monthKey(MONTHS[0])}-01 → ${TODAY.toISOString().slice(0, 10)} (dynamic)`);
  console.log(`Inserted:         ${ACCOUNTS.length} accounts · ${txs.length} transactions · ${savTxs.length} savings entries`);
  console.log(`                  ${transfers.length} transfers · ${BUDGETS.length} budgets (${CATEGORY_BUDGETS.length} category budgets)`);
  console.log(`                  ${GOALS.length} goals (${goalTxs.length} earmarks) · ${RECURRINGS.length} recurrings · ${BILLS.length} bills`);
  console.log(`                  ${NET_WORTH.length} net-worth items · ${NOTIFICATIONS.length} notifications`);
  console.log(`Opening balance:  ${money(originalOpening)} → ${money(DEMO_OPENING_BALANCE)} (restorable via --prune)`);
  console.log("\n--- Derived account balances (app formulas, must be ≥ 0) ---");
  for (const a of ACCOUNTS) {
    const b = rec.bal.get(a.id);
    console.log(`  ${a.name.padEnd(16)} opening ${String(a.openingBalance).padStart(7)} + credits ${String(b.credits).padStart(7)} − debits ${String(b.debits).padStart(7)} = ${money(b.balance)}`);
  }
  console.log(`\n  TOTAL SAVINGS (savings-marked accounts): ${money(rec.totalSavings)}`);
  console.log(`  AVAILABLE BALANCE = ${money(DEMO_OPENING_BALANCE)} + ${money(rec.totalIncome)} − ${money(rec.totalExpenses)} − ${money(rec.savingsSourcedIncome)} (savings-source income) = ${money(rec.available)}`);
  console.log("\n--- Monthly breakdown (income · expenses · savings added) ---");
  for (const m of rec.monthly) console.log(`  ${m.month}:  income ${money(m.income)} · expenses ${money(m.expenses)} · savings added ${money(m.added)} · ${m.txCount} txs`);
  console.log("\n--- Budget utilisation (spent / limit) ---");
  for (const b of BUDGETS) {
    const spent = rec.monthly[b.mi].expenses;
    const util = (spent / b.limit) * 100;
    const status = util >= 110 ? "EXCEEDED" : util >= 100 ? "CRITICAL" : util >= 80 ? "WARNING" : "OK";
    console.log(`  ${monthKey(MONTHS[b.mi])}:  ${money(spent)} / ${money(b.limit)} → ${util.toFixed(1)}% ${status}`);
  }
  console.log(`\n  Goal earmarks: ${money(earmarked)} of ${money(rec.totalSavings)} savings — no double counting.`);
  console.log("  Lowest day-end balances during the window (all ≥ 0):");
  for (const a of ACCOUNTS) {
    const tr = rec.troughs.get(a.id);
    console.log(`    ${a.name.padEnd(16)} ${money(tr.v).padStart(14)} on ${tr.d ? tr.d.toISOString().slice(0, 10) : "—"}`);
  }
  console.log("\nAll consistency checks passed. Done.\n");
}

/** Deletes ONLY demo-prefixed records of the admin (FK-safe order). */
async function deleteDemoData(uid) {
  await db.notification.deleteMany({ where: { userId: uid, id: { startsWith: DEMO } } });
  await db.netWorthItem.deleteMany({ where: { userId: uid, id: { startsWith: DEMO } } });
  await db.recurringBill.deleteMany({ where: { userId: uid, id: { startsWith: DEMO } } });
  await db.savingsGoalTransaction.deleteMany({ where: { userId: uid, id: { startsWith: DEMO } } });
  await db.goal.deleteMany({ where: { userId: uid, id: { startsWith: DEMO } } });
  await db.categoryBudget.deleteMany({ where: { budget: { userId: uid, id: { startsWith: DEMO } } } });
  await db.budget.deleteMany({ where: { userId: uid, id: { startsWith: DEMO } } });
  await db.recurring.deleteMany({ where: { userId: uid, id: { startsWith: DEMO } } });
  await db.accountTransfer.deleteMany({ where: { userId: uid, id: { startsWith: DEMO } } });
  await db.savingsTransaction.deleteMany({ where: { userId: uid, id: { startsWith: DEMO } } });
  await db.transaction.deleteMany({ where: { userId: uid, id: { startsWith: DEMO } } });
  await db.bankAccount.deleteMany({ where: { userId: uid, id: { startsWith: DEMO } } });
}

function readState() { try { return JSON.parse(fs.readFileSync(STATE_FILE, "utf8")); } catch { return null; } }
function writeState(s) { fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2)); }

main()
  .catch((err) => { console.error("SEED FAILED:", err.message); process.exitCode = 1; })
  .finally(() => db.$disconnect());
