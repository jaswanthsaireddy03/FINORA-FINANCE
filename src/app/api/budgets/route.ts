import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, requireUser, unauthorizedResponse, userExists } from "@/lib/auth";
import { TX_OPTS } from "@/lib/accounts";
import { getBudgetBundle } from "@/lib/budget";
import { checkBudgetNotifications, ensureSettings } from "@/lib/seed";
import { formatMoney, round2 } from "@/lib/format";
import type { BudgetResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

const MONTH_RE = /^\d{4}-\d{2}$/;

const putSchema = z.object({
  month: z.string().regex(MONTH_RE, "Invalid month"),
  limit: z.number().min(1, "Budget limit must be at least 1").max(999_999_999, "Budget limit is too large"),
  description: z.string().trim().max(200, "Description must be under 200 characters").nullable().optional(),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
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

// GET /api/budgets?month=YYYY-MM&today=YYYY-MM-DD — budget + category allocations + unallocated spending + insights.
export async function GET(req: NextRequest) {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const month = req.nextUrl.searchParams.get("month") ?? "";
  const today = req.nextUrl.searchParams.get("today") ?? undefined;
  if (!MONTH_RE.test(month)) return NextResponse.json({ error: "Invalid month." }, { status: 400 });

  const [exists, body] = await Promise.all([
    userExists(userId),
    getBudgetBundle(userId, month, today),
  ]);
  if (!exists) return unauthorizedResponse();
  return NextResponse.json(body);
}

// PUT /api/budgets — create or update the monthly budget (limit, optional description, category allocations).
export async function PUT(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = putSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const { month, limit, description, today, categoryBudgets } = parsed.data;
    const cleanLimit = round2(limit);
    const cleanDescription = description !== undefined ? (description?.trim() || null) : undefined;

    let catBudgets: { categoryId: string; limit: number }[] = [];
    if (categoryBudgets && categoryBudgets.length > 0) {
      const uniqueIds = new Set(categoryBudgets.map((c) => c.categoryId));
      if (uniqueIds.size !== categoryBudgets.length) {
        return NextResponse.json({ error: "Duplicate category allocations are not allowed." }, { status: 400 });
      }
      const ids = [...uniqueIds];
      const cats = await db.category.findMany({ where: { userId: auth.user.id, id: { in: ids }, type: "EXPENSE" } });
      if (cats.length !== ids.length) {
        return NextResponse.json({ error: "One or more categories are invalid." }, { status: 400 });
      }
      const sum = round2(categoryBudgets.reduce((s, c) => s + c.limit, 0));
      if (sum > cleanLimit) {
        const settings = await ensureSettings(auth.user.id);
        const excess = formatMoney(round2(sum - cleanLimit), settings.currency);
        return NextResponse.json(
          {
            error: `Your category allocations exceed the monthly budget by ${excess}. Reduce the allocations or increase your monthly budget.`,
          },
          { status: 400 }
        );
      }
      catBudgets = categoryBudgets
        .filter((c) => c.limit > 0)
        .map((c) => ({ categoryId: c.categoryId, limit: round2(c.limit) }));
    }

    await db.$transaction(async (tx) => {
      const budget = await tx.budget.upsert({
        where: { userId_month: { userId: auth.user.id, month } },
        update: {
          limit: cleanLimit,
          ...(cleanDescription !== undefined ? { description: cleanDescription } : {}),
        },
        create: {
          userId: auth.user.id,
          month,
          limit: cleanLimit,
          description: cleanDescription ?? null,
        },
      });

      if (categoryBudgets !== undefined) {
        await tx.categoryBudget.deleteMany({ where: { budgetId: budget.id } });
        if (catBudgets.length > 0) {
          await tx.categoryBudget.createMany({
            data: catBudgets.map((c) => ({ budgetId: budget.id, categoryId: c.categoryId, limit: c.limit })),
          });
        }
      }
    }, TX_OPTS);

    await checkBudgetNotifications(auth.user, month);
    return NextResponse.json(await getBudgetBundle(auth.user.id, month, today) satisfies BudgetResponse);
  } catch (err) {
    console.error("budget save error", err);
    return NextResponse.json({ error: "Could not save the budget." }, { status: 500 });
  }
}
