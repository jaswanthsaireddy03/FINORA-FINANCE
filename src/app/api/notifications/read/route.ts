import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth";

const schema = z.object({
  ids: z.array(z.string()).max(100).optional(),
  all: z.boolean().optional(),
});

// POST /api/notifications/read — mark specific or all notifications as read.
export async function POST(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    }
    if (parsed.data.all) {
      await db.notification.updateMany({ where: { userId: auth.user.id, isRead: false }, data: { isRead: true } });
    } else if (parsed.data.ids && parsed.data.ids.length > 0) {
      await db.notification.updateMany({
        where: { userId: auth.user.id, id: { in: parsed.data.ids } },
        data: { isRead: true },
      });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("notifications read error", err);
    return NextResponse.json({ error: "Could not update notifications." }, { status: 500 });
  }
}
