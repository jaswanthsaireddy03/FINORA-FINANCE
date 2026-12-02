/** One-off cleanup: removes E2E test data so the admin account is pristine.
 *  Deletes in dependency order (records first, then accounts), then removes
 *  the throwaway isolation-test user entirely. */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  // 1. Remove the isolation test user (cascades everything it owns).
  await prisma.user.deleteMany({ where: { email: "iso-test@yoca.app" } });

  const admin = await prisma.user.findUnique({ where: { email: "admin@yoca.app" } });
  if (!admin) {
    console.log("admin not found");
    return;
  }
  const uid = admin.id;

  // 2. Delete admin test records (created during E2E verification).
  const tx = await prisma.transaction.deleteMany({ where: { userId: uid } });
  const sv = await prisma.savingsTransaction.deleteMany({ where: { userId: uid } });
  const tr = await prisma.accountTransfer.deleteMany({ where: { userId: uid } });
  const gt = await prisma.savingsGoalTransaction.deleteMany({ where: { userId: uid } });
  const goal = await prisma.goal.deleteMany({ where: { userId: uid } });
  const bill = await prisma.recurringBill.deleteMany({ where: { userId: uid } });
  const nw = await prisma.netWorthItem.deleteMany({ where: { userId: uid } });
  const notif = await prisma.notification.deleteMany({ where: { userId: uid } });

  // 3. Delete the test bank accounts (safe now — no records reference them).
  const acc = await prisma.bankAccount.deleteMany({ where: { userId: uid } });

  // 4. Reset the default categories' transactionCount side effects (none stored),
  //    and reset test-modified settings thresholds to defaults.
  await prisma.userSettings.updateMany({
    where: { userId: uid },
    data: { lowBalanceThreshold: 0, largeExpenseThreshold: 0, savingsDropPercent: 20 },
  });

  console.log(JSON.stringify({ tx: tx.count, savings: sv.count, transfers: tr.count, goalTxs: gt.count, goals: goal.count, bills: bill.count, netWorth: nw.count, notifications: notif.count, accounts: acc.count }, null, 2));
}

main()
  .catch((err) => {
    console.error("cleanup failed:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
