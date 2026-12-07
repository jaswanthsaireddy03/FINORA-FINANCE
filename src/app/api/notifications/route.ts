import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { notifyBillDue } from "@/lib/alerts";
import { ensureSettings } from "@/lib/seed";

export const dynamic = "force-dynamic";

// GET /api/notifications — latest 30 + unread count. Also generates bill/EMI
// reminders (idempotent, deduped by key) for bills due within their reminder
// window or already overdue.
export async function GET() {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  // Bill reminders: active bills due within reminderDaysBefore (or overdue).
  try {
    const settings = await ensureSettings(auth.user.id);
    const todayUtc = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");
    const bills = await db.recurringBill.findMany({ where: { userId: auth.user.id, isActive: true } });
    const tasks: Promise<unknown>[] = [];
    for (const b of bills) {
      const daysLeft = Math.round((b.dueDate.getTime() - todayUtc.getTime()) / 86_400_000);
      // Fire when within the reminder window, or overdue (re-check window so a
      // long-overdue bill keeps a single deduped reminder).
      if (daysLeft <= b.reminderDaysBefore && daysLeft >= -30) {
        tasks.push(notifyBillDue(auth.user.id, b, daysLeft, settings.currency));
      }
    }
    if (tasks.length > 0) await Promise.all(tasks);
  } catch (err) {
    console.error("bill reminder generation error", err);
  }

  const [notifications, unread] = await Promise.all([
    db.notification.findMany({
      where: { userId: auth.user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    db.notification.count({ where: { userId: auth.user.id, isRead: false } }),
  ]);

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
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const res = await db.notification.deleteMany({ where: { userId: auth.user.id } });
    return NextResponse.json({ ok: true, deleted: res.count });
  } catch (err) {
    console.error("notifications clear error", err);
    return NextResponse.json({ error: "Could not clear notifications." }, { status: 500 });
  }
}
