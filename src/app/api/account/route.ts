import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { clearSessionCookie, requireUser, verifyPassword } from "@/lib/auth";

const schema = z.object({ password: z.string().min(1, "Enter your password to confirm") });

// Deletes the account and ALL user-owned data (cascade deletes: transactions,
// budgets, categories, goals, recurrings, notifications, settings).
export async function DELETE(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    if (!verifyPassword(parsed.data.password, auth.user.passwordHash)) {
      return NextResponse.json({ error: "Incorrect password." }, { status: 400 });
    }
    await db.user.delete({ where: { id: auth.user.id } });
    await clearSessionCookie();
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("account delete error", err);
    return NextResponse.json({ error: "Could not delete the account." }, { status: 500 });
  }
}
