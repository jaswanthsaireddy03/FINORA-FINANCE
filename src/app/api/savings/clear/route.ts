import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { isSavingsAccount, SAVINGS_ENTRY_TOKEN_PREFIX, TX_OPTS } from "@/lib/accounts";

export const dynamic = "force-dynamic";

/** Notification types that belong exclusively to the Savings module.
 *  SAVINGS  — spending-from-savings notices & significant-savings-decrease alerts
 *  GOAL     — savings-goal milestone notices
 *  MILESTONE— reserved savings-goal milestone type (kept for completeness)
 *  Everything else (BUDGET, RECURRING, LOW_BALANCE, BILL, …) is shared with
 *  other modules and is never touched here. */
const SAVINGS_NOTIFICATION_TYPES = ["SAVINGS", "GOAL", "MILESTONE"] as const;

const CONFIRM_PHRASE = "CLEAR SAVINGS";

/** Savings-marked account ids for a user (same classifier the balance rules,
 *  savings analytics and the Savings tab's transaction list all use). */
async function savingsAccountIds(userId: string): Promise<string[]> {
  const accounts = await db.bankAccount.findMany({
    where: { userId },
    select: { id: true, type: true, purpose: true },
  });
  return accounts.filter(isSavingsAccount).map((a) => a.id);
}

// GET /api/savings/clear — preview of exactly what Clear All Savings Data would
// remove for the authenticated user. Read-only; deletes nothing.
export async function GET() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const userId = auth.user.id;

  const savingsIds = await savingsAccountIds(userId);
  const linkedTxWhere = {
    userId,
    OR: [
      ...(savingsIds.length ? [{ accountId: { in: savingsIds } }] : []),
      { clientToken: { startsWith: SAVINGS_ENTRY_TOKEN_PREFIX } },
    ],
  };
  const [savingsEntries, savingsSourcedTransactions, goals, goalTransactions, notifications] = await Promise.all([
    db.savingsTransaction.count({ where: { userId } }),
    db.transaction.count({ where: linkedTxWhere }),
    db.goal.count({ where: { userId } }),
    db.savingsGoalTransaction.count({ where: { userId } }),
    db.notification.count({ where: { userId, type: { in: [...SAVINGS_NOTIFICATION_TYPES] } } }),
  ]);

  const savingsTransactions = savingsEntries + savingsSourcedTransactions;
  const totalRecords = savingsTransactions + goals + goalTransactions + notifications;

  return NextResponse.json(
    {
      savingsEntries,
      savingsSourcedTransactions,
      goals,
      goalTransactions,
      notifications,
      savingsTransactions,
      totalRecords,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

const confirmSchema = z.object({ confirm: z.literal(CONFIRM_PHRASE) });

// POST /api/savings/clear — permanently deletes ONLY the user's savings-related
// records, inside a single atomic database transaction:
//   · Savings entries (deposits & withdrawals)               → SavingsTransaction
//   · Savings-sourced income/expense transactions            → Transaction (source = savings account)
//   · Savings goals + their contribution/withdrawal history  → Goal + SavingsGoalTransaction
//   · Savings-specific notifications                         → Notification (SAVINGS / GOAL / MILESTONE)
//
// NEVER touched: bank accounts, transfers, bills, net-worth items, regular
// income/expense transactions, budgets, categories, profile or auth records.
// Account balances, Total Savings and savings analytics are all derived from
// movement records, so they recalculate correctly and instantly after the
// delete — no stored balances to drift, no orphaned records possible.
// If ANY delete fails the whole transaction rolls back: no partial deletion.
export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;
  const userId = auth.user.id;

  try {
    const parsed = confirmSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: `Type "${CONFIRM_PHRASE}" to confirm before clearing savings data.` },
        { status: 400 }
      );
    }

    const deleted = await db.$transaction(async (tx) => {
      // Savings classification snapshot inside the transaction (sequential
      // queries — SQLite-safe inside an interactive transaction).
      const accounts = await tx.bankAccount.findMany({
        where: { userId },
        select: { id: true, type: true, purpose: true },
      });
      const savingsIds = accounts.filter(isSavingsAccount).map((a) => a.id);

      // Delete children before parents so nothing is orphaned mid-transaction.
      const goalTransactions = await tx.savingsGoalTransaction.deleteMany({ where: { userId } });
      const goals = await tx.goal.deleteMany({ where: { userId } });
      const savingsEntries = await tx.savingsTransaction.deleteMany({ where: { userId } });
      const savingsSourcedTransactions = await tx.transaction.deleteMany({
        where: {
          userId,
          OR: [
            ...(savingsIds.length ? [{ accountId: { in: savingsIds } }] : []),
            { clientToken: { startsWith: SAVINGS_ENTRY_TOKEN_PREFIX } },
          ],
        },
      });
      const notifications = await tx.notification.deleteMany({
        where: { userId, type: { in: [...SAVINGS_NOTIFICATION_TYPES] } },
      });

      return {
        savingsEntries: savingsEntries.count,
        savingsSourcedTransactions: savingsSourcedTransactions.count,
        goals: goals.count,
        goalTransactions: goalTransactions.count,
        notifications: notifications.count,
      };
    }, TX_OPTS);

    const totalDeleted =
      deleted.savingsEntries +
      deleted.savingsSourcedTransactions +
      deleted.goals +
      deleted.goalTransactions +
      deleted.notifications;

    return NextResponse.json({ deleted, totalDeleted });
  } catch (err) {
    console.error("savings clear error", err);
    return NextResponse.json(
      { error: "Could not clear savings data. Your records were preserved — nothing was deleted." },
      { status: 500 }
    );
  }
}
