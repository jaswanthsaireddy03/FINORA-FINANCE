import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, requireUser, unauthorizedResponse, userExists } from "@/lib/auth";
import { serializeRecurring } from "@/lib/recurring-helpers";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const createSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE"]),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999),
  description: z.string().trim().min(1, "Description is required").max(120),
  notes: z.string().max(500).nullable().optional(),
  categoryId: z.string().min(1, "Category is required"),
  accountId: z.string().nullable().optional(),
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]),
  startDate: z.string().regex(DATE_RE, "Invalid start date"),
});

export async function GET() {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const [exists, recurrings] = await Promise.all([
    userExists(userId),
    db.recurring.findMany({
      where: { userId },
      include: { category: true, account: { select: { name: true } } },
      orderBy: { nextRunDate: "asc" },
    }),
  ]);
  if (!exists) return unauthorizedResponse();
  return NextResponse.json(recurrings.map(serializeRecurring));
}

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = createSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const { type, amount, description, notes, categoryId, accountId, frequency, startDate } = parsed.data;

    const category = await db.category.findFirst({ where: { id: categoryId, userId: auth.user.id, type } });
    if (!category) {
      return NextResponse.json({ error: "Invalid category for this transaction type." }, { status: 400 });
    }

    if (accountId) {
      const account = await db.bankAccount.findFirst({ where: { id: accountId, userId: auth.user.id } });
      if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });
      if (account.status !== "ACTIVE") {
        return NextResponse.json({ error: `The account ${account.name} is inactive.` }, { status: 400 });
      }
    }

    const recurring = await db.recurring.create({
      data: {
        userId: auth.user.id,
        type,
        amount,
        description,
        notes: notes || null,
        categoryId,
        accountId: accountId || null,
        frequency,
        startDate: new Date(`${startDate}T00:00:00.000Z`),
        nextRunDate: new Date(`${startDate}T00:00:00.000Z`),
      },
      include: { category: true, account: { select: { name: true } } },
    });
    return NextResponse.json(serializeRecurring(recurring));
  } catch (err) {
    console.error("recurring create error", err);
    return NextResponse.json({ error: "Could not create the recurring transaction." }, { status: 500 });
  }
}
