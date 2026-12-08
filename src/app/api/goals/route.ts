import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, requireUser, unauthorizedResponse, userExists } from "@/lib/auth";
import { serializeGoal } from "@/lib/serialize";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const createSchema = z.object({
  name: z.string().trim().min(1, "Goal name is required").max(60),
  targetAmount: z.number().positive("Target amount must be greater than zero").max(999_999_999),
  savedAmount: z.number().min(0).max(999_999_999).optional(),
  targetDate: z.string().regex(DATE_RE).nullable().optional(),
  description: z.string().max(300).nullable().optional(),
  accountId: z.string().nullable().optional(), // optional linked savings account
});

export async function GET() {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const [exists, goals] = await Promise.all([
    userExists(userId),
    db.goal.findMany({
      where: { userId },
      include: { account: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  if (!exists) return unauthorizedResponse();
  return NextResponse.json(goals.map(serializeGoal));
}

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = createSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const { name, targetAmount, savedAmount, targetDate, description, accountId } = parsed.data;
    if (savedAmount !== undefined && savedAmount > targetAmount) {
      return NextResponse.json({ error: "Saved amount cannot exceed the target amount." }, { status: 400 });
    }
    if (accountId) {
      const account = await db.bankAccount.findFirst({ where: { id: accountId, userId: auth.user.id } });
      if (!account) return NextResponse.json({ error: "Linked account not found." }, { status: 404 });
    }
    const goal = await db.goal.create({
      data: {
        userId: auth.user.id,
        name,
        targetAmount,
        savedAmount: savedAmount ?? 0,
        targetDate: targetDate ? new Date(`${targetDate}T00:00:00.000Z`) : null,
        description: description || null,
        accountId: accountId || null,
      },
      include: { account: true },
    });
    return NextResponse.json(serializeGoal(goal));
  } catch (err) {
    console.error("goal create error", err);
    return NextResponse.json({ error: "Could not create the goal." }, { status: 500 });
  }
}
