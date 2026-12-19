import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, requireUser, unauthorizedResponse, userExists } from "@/lib/auth";
import { processDueRecurrings, serializeRecurring } from "@/lib/recurring-helpers";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const createSchema = z.object({
  type: z.enum(["INCOME", "EXPENSE", "TRANSFER"]),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999),
  description: z.string().trim().min(1, "Description is required").max(120),
  notes: z.string().max(500).nullable().optional(),
  categoryId: z.string().nullable().optional(),
  accountId: z.string().nullable().optional(),
  toAccountId: z.string().nullable().optional(),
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
      include: {
        category: true,
        account: { select: { name: true } },
        toAccount: { select: { name: true } },
      },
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
    const { type, amount, description, notes, categoryId, accountId, toAccountId, frequency, startDate } = parsed.data;

    if (type === "TRANSFER") {
      if (!accountId || !toAccountId) {
        return NextResponse.json({ error: "Select both source and destination accounts." }, { status: 400 });
      }
      if (accountId === toAccountId) {
        return NextResponse.json({ error: "Source and destination accounts must be different." }, { status: 400 });
      }
      const accounts = await db.bankAccount.findMany({
        where: { userId: auth.user.id, id: { in: [accountId, toAccountId] } },
      });
      const from = accounts.find((a) => a.id === accountId);
      const to = accounts.find((a) => a.id === toAccountId);
      if (!from || !to) return NextResponse.json({ error: "Account not found." }, { status: 404 });
      if (from.status !== "ACTIVE" || to.status !== "ACTIVE") {
        const inactive = from.status !== "ACTIVE" ? from.name : to.name;
        return NextResponse.json({ error: `The account ${inactive} is inactive.` }, { status: 400 });
      }
    } else {
      if (!categoryId) {
        return NextResponse.json({ error: "Category is required." }, { status: 400 });
      }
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
    }

    const startUtc = new Date(`${startDate}T00:00:00.000Z`);
    const created = await db.recurring.create({
      data: {
        userId: auth.user.id,
        type,
        amount,
        description,
        notes: notes || null,
        categoryId: type === "TRANSFER" ? null : categoryId!,
        accountId: accountId || null,
        toAccountId: type === "TRANSFER" ? toAccountId! : null,
        frequency,
        startDate: startUtc,
        nextRunDate: startUtc,
      },
      include: {
        category: true,
        account: { select: { name: true } },
        toAccount: { select: { name: true } },
      },
    });

    // If the chosen startDate is today or earlier, execute due occurrence(s) right away.
    const now = new Date();
    const endOfToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 23, 59, 59, 999));
    if (startUtc <= endOfToday) {
      await processDueRecurrings(auth.user.id);
      const refreshed = await db.recurring.findUnique({
        where: { id: created.id },
        include: {
          category: true,
          account: { select: { name: true } },
          toAccount: { select: { name: true } },
        },
      });
      if (refreshed) return NextResponse.json(serializeRecurring(refreshed));
    }

    return NextResponse.json(serializeRecurring(created));
  } catch (err) {
    console.error("recurring create error", err);
    return NextResponse.json({ error: "Could not create the recurring transaction." }, { status: 500 });
  }
}
