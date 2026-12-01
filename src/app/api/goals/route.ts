import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const createSchema = z.object({
  name: z.string().trim().min(1, "Goal name is required").max(60),
  targetAmount: z.number().positive("Target amount must be greater than zero").max(999_999_999),
  savedAmount: z.number().min(0).max(999_999_999).optional(),
  targetDate: z.string().regex(DATE_RE).nullable().optional(),
  description: z.string().max(300).nullable().optional(),
});

export async function GET() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const goals = await db.goal.findMany({ where: { userId: auth.user.id }, orderBy: { createdAt: "desc" } });
  return NextResponse.json(
    goals.map((g) => ({
      id: g.id,
      name: g.name,
      targetAmount: g.targetAmount,
      savedAmount: g.savedAmount,
      targetDate: g.targetDate ? g.targetDate.toISOString() : null,
      description: g.description,
      createdAt: g.createdAt.toISOString(),
    }))
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = createSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const { name, targetAmount, savedAmount, targetDate, description } = parsed.data;
    if (savedAmount !== undefined && savedAmount > targetAmount) {
      return NextResponse.json({ error: "Saved amount cannot exceed the target amount." }, { status: 400 });
    }
    const goal = await db.goal.create({
      data: {
        userId: auth.user.id,
        name,
        targetAmount,
        savedAmount: savedAmount ?? 0,
        targetDate: targetDate ? new Date(`${targetDate}T00:00:00.000Z`) : null,
        description: description || null,
      },
    });
    return NextResponse.json({
      id: goal.id, name: goal.name, targetAmount: goal.targetAmount, savedAmount: goal.savedAmount,
      targetDate: goal.targetDate?.toISOString() ?? null, description: goal.description,
      createdAt: goal.createdAt.toISOString(),
    });
  } catch (err) {
    console.error("goal create error", err);
    return NextResponse.json({ error: "Could not create the goal." }, { status: 500 });
  }
}
