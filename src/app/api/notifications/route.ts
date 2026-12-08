import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getVerifiedCookieUserId, requireUserId, unauthorizedResponse, userExists } from "@/lib/auth";
import { ensureSettings } from "@/lib/seed";
import { formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";

// GET /api/notifications — latest 30 + unread count. Also generates bill/EMI
// reminders (idempotent, deduped by key) for bills due within their reminder
// window or already overdue.
export async function GET() {
  const userId = await getVerifiedCookieUserId();
  if (!userId) return unauthorizedResponse();

  const todayUtc = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");

  const [exists, settings, bills, initialNotifications, initialUnread] = await Promise.all([
    userExists(userId),
    ensureSettings(userId),
    db.recurringBill.findMany({
      where: { userId, isActive: true },
      select: { id: true, name: true, amount: true, dueDate: true, reminderDaysBefore: true },
    }),
    db.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    db.notification.count({ where: { userId, isRead: false } }),
  ]);

  if (!exists) return unauthorizedResponse();

  let notifications = initialNotifications;
  let unread = initialUnread;

  // Check if any due/overdue bill lacks its deduped reminder notification.
  try {
    const dueBills: { key: string; title: string; message: string }[] = [];
    for (const b of bills) {
      const daysLeft = Math.round((b.dueDate.getTime() - todayUtc.getTime()) / 86_400_000);
      if (daysLeft <= b.reminderDaysBefore && daysLeft >= -30) {
        const due = b.dueDate.toISOString().slice(0, 10);
        dueBills.push({
          key: `bill-${b.id}-${due}`,
          title: `Bill due: ${b.name}`,
          message:
            daysLeft < 0
              ? `${b.name} (${formatMoney(b.amount, settings.currency)}) was due ${Math.abs(daysLeft)} day(s) ago and is still unpaid.`
              : `${b.name} (${formatMoney(b.amount, settings.currency)}) is due ${daysLeft === 0 ? "today" : `in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`}.`,
        });
      }
    }

    if (dueBills.length > 0) {
      const seenInTop = new Set(notifications.map((n) => n.key).filter(Boolean));
      const missingFromTop = dueBills.filter((c) => !seenInTop.has(c.key));

      if (missingFromTop.length > 0) {
        const existing = await db.notification.findMany({
          where: { key: { in: missingFromTop.map((c) => c.key) } },
          select: { key: true },
        });
        const existingSet = new Set(existing.map((e) => e.key));
        const toInsert = missingFromTop
          .filter((c) => !existingSet.has(c.key))
          .map((c) => ({ userId, key: c.key, type: "BILL", title: c.title, message: c.message }));

        if (toInsert.length > 0) {
          await db.notification.createMany({ data: toInsert, skipDuplicates: true });
          [notifications, unread] = await Promise.all([
            db.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 30 }),
            db.notification.count({ where: { userId, isRead: false } }),
          ]);
        }
      }
    }
  } catch (err) {
    console.error("bill reminder generation error", err);
  }

  return NextResponse.json(
    {
      notifications: notifications.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        isRead: n.isRead,
        createdAt: n.createdAt.toISOString(),
      })),
      unread,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

// DELETE /api/notifications — clear all notifications for the current user.
export async function DELETE() {
  const auth = await requireUserId();
  if ("response" in auth) return auth.response;

  try {
    const res = await db.notification.deleteMany({ where: { userId: auth.userId } });
    return NextResponse.json({ ok: true, deleted: res.count });
  } catch (err) {
    console.error("notifications clear error", err);
    return NextResponse.json({ error: "Could not clear notifications." }, { status: 500 });
  }
}
