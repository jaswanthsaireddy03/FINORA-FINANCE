import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { ensureSettings } from "@/lib/seed";
import { dateKey } from "@/lib/format";

export const dynamic = "force-dynamic";

function csvEscape(v: string): string {
  if (/[",\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

// GET /api/export-all?format=json|csv — full financial data export (for backups
// and the Settings → Data Management section).
export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const userId = auth.user.id;

  const [settings, categories, transactions, budgets, goals, recurrings] = await Promise.all([
    ensureSettings(userId),
    db.category.findMany({ where: { userId }, orderBy: { name: "asc" } }),
    db.transaction.findMany({ where: { userId }, include: { category: true }, orderBy: { date: "desc" } }),
    db.budget.findMany({ where: { userId }, include: { categoryBudgets: true }, orderBy: { month: "desc" } }),
    db.goal.findMany({ where: { userId }, orderBy: { createdAt: "desc" } }),
    db.recurring.findMany({
      where: { userId },
      include: {
        category: true,
        account: { select: { name: true } },
        toAccount: { select: { name: true } },
      },
    }),
  ]);

  const format = req.nextUrl.searchParams.get("format") || "json";

  if (format === "csv") {
    const header = "Date,Type,Category,Description,Amount,Notes,Source";
    const lines: string[] = [];
    for (const t of transactions) {
      lines.push(
        [
          dateKey(t.date),
          t.type === "INCOME" ? "Income" : "Expense",
          t.category.name,
          t.description,
          t.amount.toFixed(2),
          t.notes ?? "",
          t.recurringId ? "Recurring" : "Manual",
        ]
          .map((v) => csvEscape(String(v)))
          .join(",")
      );
    }
    return new NextResponse([header, ...lines].join("\n"), {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="finora-export-${dateKey(new Date())}.csv"`,
      },
    });
  }

  const body = {
    exportedAt: new Date().toISOString(),
    app: "FINORA",
    user: { name: auth.user.name, email: auth.user.email },
    settings: {
      currency: settings.currency,
      dateFormat: settings.dateFormat,
      firstDayOfWeek: settings.firstDayOfWeek,
      defaultPeriod: settings.defaultPeriod,
      theme: settings.theme,
      openingBalance: settings.openingBalance,
    },
    openingBalance: settings.openingBalance,
    categories: categories.map((c) => ({ name: c.name, type: c.type, color: c.color, isCustom: c.isCustom })),
    transactions: transactions.map((t) => ({
      date: dateKey(t.date),
      type: t.type,
      category: t.category.name,
      description: t.description,
      amount: t.amount,
      notes: t.notes,
      source: t.recurringId ? "recurring" : "manual",
    })),
    budgets: budgets.map((b) => ({
      month: b.month,
      limit: b.limit,
      categoryBudgets: b.categoryBudgets.map((cb) => {
        const cat = categories.find((c) => c.id === cb.categoryId);
        return { category: cat?.name ?? cb.categoryId, limit: cb.limit };
      }),
    })),
    goals: goals.map((g) => ({
      name: g.name,
      targetAmount: g.targetAmount,
      savedAmount: g.savedAmount,
      targetDate: g.targetDate ? dateKey(g.targetDate) : null,
      description: g.description,
    })),
    recurring: recurrings.map((r) => ({
      type: r.type,
      amount: r.amount,
      description: r.description,
      category: r.category?.name ?? (r.type === "TRANSFER" ? "Account Transfer" : "Uncategorized"),
      account: r.account?.name ?? null,
      toAccount: r.toAccount?.name ?? null,
      frequency: r.frequency,
      startDate: dateKey(r.startDate),
      nextRunDate: dateKey(r.nextRunDate),
      isActive: r.isActive,
    })),
  };

  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="finora-backup-${dateKey(new Date())}.json"`,
    },
  });
}
