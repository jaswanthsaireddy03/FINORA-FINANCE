import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { getBudgetStatus, getCategoryBudgets } from "@/lib/budget";
import { checkBudgetNotifications } from "@/lib/seed";
import { round2 } from "@/lib/format";
import type { BudgetResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

const MONTH_RE = /^\d{4}-\d{2}$/;

const putSchema = z.object({
  month: z.string().regex(MONTH_RE, "Invalid month"),
  limit: z.number().min(1, "Budget limit must be at least 1").max(999_999_999, "Budget limit is too large"),
  categoryBudgets: z
    .array(
      z.object({
        categoryId: z.string().min(1),
        limit: z.number().min(0).max(999_999_999),
      })
    )
    .max(60)
    .optional(),
});

// GET /api/budgets?month=YYYY-MM — budget + category budgets + spent for that month.
export async function GET(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  const month = req.nextUrl.searchParams.get("month") ?? "";
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: "Invalid month." }, { status: 400 });

  const [status, categoryBudgets] = await Promise.all([
    getBudgetStatus(auth.user.id, month),
    getCategoryBudgets(auth.user.id, month),
  ]);
  const body: BudgetResponse = { ...status, categoryBudgets };
  return NextResponse.json(body);
}

// PUT /api/budgets — set/replace the monthly budget (and optional category budgets).
export async function PUT(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = putSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const { month, limit, categoryBudgets } = parsed.data;

    // Validate every category belongs to this user and is an EXPENSE category.
    let catBudgets: { categoryId: string; limit: number }[] = [];
    if (categoryBudgets && categoryBudgets.length > 0) {
      const ids = [...new Set(categoryBudgets.map((c) => c.categoryId))];
      const cats = await db.category.findMany({ where: { userId: auth.user.id, id: { in: ids }, type: "EXPENSE" } });
      if (cats.length !== ids.length) {
        return NextResponse.json({ error: "One or more categories are invalid." }, { status: 400 });
      }
      const sum = categoryBudgets.reduce((s, c) => s + c.limit, 0);
      if (sum > limit) {
        return NextResponse.json(
          { error: "Category budgets (total) cannot exceed the monthly budget limit." },
          { status: 400 }
        );
      }
      catBudgets = categoryBudgets
        .filter((c) => c.limit > 0)
        .map((c) => ({ categoryId: c.categoryId, limit: round2(c.limit) }));
    }

    await db.budget.upsert({
      where: { userId_month: { userId: auth.user.id, month } },
      update: { limit: round2(limit) },
      create: { userId: auth.user.id, month, limit: round2(limit) },
    });

    if (categoryBudgets) {
      // replace all category budgets for this month
      const budget = await db.budget.findUniqueOrThrow({ where: { userId_month: { userId: auth.user.id, month } } });
      await db.categoryBudget.deleteMany({ where: { budgetId: budget.id } });
      if (catBudgets.length > 0) {
        await db.categoryBudget.createMany({
          data: catBudgets.map((c) => ({ budgetId: budget.id, categoryId: c.categoryId, limit: c.limit })),
        });
      }
    }

    await checkBudgetNotifications(auth.user, month);
    const [status, cb] = await Promise.all([
      getBudgetStatus(auth.user.id, month),
      getCategoryBudgets(auth.user.id, month),
    ]);
    return NextResponse.json({ ...status, categoryBudgets: cb } satisfies BudgetResponse);
  } catch (err) {
    console.error("budget save error", err);
    return NextResponse.json({ error: "Could not save the budget." }, { status: 500 });
  }
}
