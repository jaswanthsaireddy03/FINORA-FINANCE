import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const updateSchema = z.object({
  name: z.string().trim().min(1, "Goal name is required").max(60).optional(),
  targetAmount: z.number().positive("Target amount must be greater than zero").max(999_999_999).optional(),
  savedAmount: z.number().min(0).max(999_999_999).optional(),
  targetDate: z.string().regex(DATE_RE).nullable().optional(),
  description: z.string().max(300).nullable().optional(),
});

const serialize = (g: { id: string; name: string; targetAmount: number; savedAmount: number; targetDate: Date | null; description: string | null; createdAt: Date }) => ({
  id: g.id,
  name: g.name,
  targetAmount: g.targetAmount,
  savedAmount: g.savedAmount,
  targetDate: g.targetDate?.toISOString() ?? null,
  description: g.description,
  createdAt: g.createdAt.toISOString(),
});

export async function PUT(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await ctx.params;

  try {
    const goal = await db.goal.findFirst({ where: { id, userId: auth.user.id } });
    if (!goal) return NextResponse.json({ error: "Goal not found." }, { status: 404 });

    const parsed = updateSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;
    const target = d.targetAmount ?? goal.targetAmount;
    const saved = d.savedAmount ?? goal.savedAmount;
    if (saved > target) {
      return NextResponse.json({ error: "Saved amount cannot exceed the target amount." }, { status: 400 });
    }

    const updated = await db.goal.update({
      where: { id },
      data: {
        ...(d.name !== undefined ? { name: d.name } : {}),
        ...(d.targetAmount !== undefined ? { targetAmount: d.targetAmount } : {}),
        ...(d.savedAmount !== undefined ? { savedAmount: d.savedAmount } : {}),
        ...(d.targetDate !== undefined ? { targetDate: d.targetDate ? new Date(`${d.targetDate}T00:00:00.000Z`) : null } : {}),
        ...(d.description !== undefined ? { description: d.description || null } : {}),
      },
    });

    // Goal completion notification (fires exactly once, when crossing 100%).
    const wasComplete = goal.savedAmount >= goal.targetAmount;
    const isComplete = updated.savedAmount >= updated.targetAmount;
    if (isComplete && !wasComplete) {
      await db.notification.upsert({
        where: { key: `goal-achieved-${id}` },
        update: {},
        create: {
          userId: auth.user.id,
          key: `goal-achieved-${id}`,
          type: "GOAL",
          title: "Goal achieved!",
          message: `Congratulations! You reached your "${updated.name}" goal.`,
        },
      });
    }

    return NextResponse.json(serialize(updated));
  } catch (err) {
    console.error("goal update error", err);
    return NextResponse.json({ error: "Could not update the goal." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await ctx.params;
  const goal = await db.goal.findFirst({ where: { id, userId: auth.user.id } });
  if (!goal) return NextResponse.json({ error: "Goal not found." }, { status: 404 });
  await db.goal.delete({ where: { id } });
  return NextResponse.json({ id });
}
