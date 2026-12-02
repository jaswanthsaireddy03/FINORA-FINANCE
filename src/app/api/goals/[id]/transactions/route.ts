import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { notifyGoalMilestone } from "@/lib/alerts";
import { ensureSettings } from "@/lib/seed";
import { round2 } from "@/lib/format";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const createSchema = z.object({
  type: z.enum(["CONTRIBUTION", "WITHDRAWAL"]),
  amount: z.number().positive("Amount must be greater than zero").max(999_999_999),
  date: z.string().regex(DATE_RE, "Select a date"),
  notes: z.string().max(300).nullable().optional(),
});

// GET /api/goals/[id]/transactions — goal-wise savings history.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  const goal = await db.goal.findFirst({ where: { id, userId: auth.user.id } });
  if (!goal) return NextResponse.json({ error: "Goal not found." }, { status: 404 });

  const txs = await db.savingsGoalTransaction.findMany({
    where: { goalId: id },
    orderBy: { date: "desc" },
    take: 200,
  });

  return NextResponse.json(
    {
      goal: { id: goal.id, name: goal.name, targetAmount: goal.targetAmount, savedAmount: goal.savedAmount },
      transactions: txs.map((t) => ({
        id: t.id,
        goalId: t.goalId,
        type: t.type as "CONTRIBUTION" | "WITHDRAWAL",
        amount: t.amount,
        date: t.date.toISOString(),
        notes: t.notes,
        createdAt: t.createdAt.toISOString(),
      })),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

// POST /api/goals/[id]/transactions — add money to / withdraw money from a
// goal. These are pure EARMARKING records: they adjust the goal's savedAmount
// and history but NEVER change any bank-account balance, so the same money is
// never counted twice (goals track allocations of existing savings).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const { id } = await params;

  try {
    const goal = await db.goal.findFirst({ where: { id, userId: auth.user.id } });
    if (!goal) return NextResponse.json({ error: "Goal not found." }, { status: 404 });

    const parsed = createSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const d = parsed.data;

    const newSaved =
      d.type === "CONTRIBUTION"
        ? round2(goal.savedAmount + d.amount)
        : round2(goal.savedAmount - d.amount);

    if (newSaved < 0) {
      return NextResponse.json(
        { error: `Withdrawal exceeds the amount allocated to this goal (${goal.savedAmount.toFixed(2)} available).` },
        { status: 400 }
      );
    }
    if (newSaved > goal.targetAmount) {
      return NextResponse.json(
        { error: `Contribution exceeds the target amount by ${(newSaved - goal.targetAmount).toFixed(2)}. Raise the target first or contribute less.` },
        { status: 400 }
      );
    }

    // Record + goal update in ONE Prisma transaction (atomic: either both
    // happen or neither does, so history and progress can never diverge).
    const [tx, updated] = await db.$transaction([
      db.savingsGoalTransaction.create({
        data: {
          userId: auth.user.id,
          goalId: id,
          type: d.type,
          amount: round2(d.amount),
          date: new Date(`${d.date}T00:00:00.000Z`),
          notes: d.notes || null,
        },
      }),
      db.goal.update({
        where: { id },
        data: { savedAmount: newSaved },
        include: { account: true },
      }),
    ]);

    // Milestone notifications (25 / 50 / 75 / 100), each firing exactly once.
    const settings = await ensureSettings(auth.user.id);
    const pctBefore = (goal.savedAmount / goal.targetAmount) * 100;
    const pctAfter = (updated.savedAmount / updated.targetAmount) * 100;
    for (const pct of [25, 50, 75, 100]) {
      if (pctBefore < pct && pctAfter >= pct) {
        await notifyGoalMilestone(auth.user.id, updated, pct, settings.currency);
      }
    }

    return NextResponse.json({
      id: tx.id,
      goalId: tx.goalId,
      type: tx.type as "CONTRIBUTION" | "WITHDRAWAL",
      amount: tx.amount,
      date: tx.date.toISOString(),
      notes: tx.notes,
      createdAt: tx.createdAt.toISOString(),
      goal: { savedAmount: updated.savedAmount, progress: updated.targetAmount > 0 ? Math.min(100, Math.round((updated.savedAmount / updated.targetAmount) * 100)) : 0 },
    });
  } catch (err) {
    console.error("goal transaction error", err);
    return NextResponse.json({ error: "Could not record the goal transaction." }, { status: 500 });
  }
}
