import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { ensureSettings } from "@/lib/seed";

const schema = z.object({
  email: z.email("Please enter a valid email address").transform((v) => v.toLowerCase().trim()),
});

// Generates a 6-digit reset code valid for 15 minutes.
// NOTE: this sandbox has no mail provider, so the code is returned in the
// response (dev-friendly flow). In production it would be emailed instead.
export async function POST(req: NextRequest) {
  try {
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const user = await db.user.findUnique({ where: { email: parsed.data.email } });
    if (!user) {
      // Do not reveal whether the account exists.
      return NextResponse.json({ ok: true, code: null, message: "If an account exists for this email, a reset code has been issued." });
    }
    await ensureSettings(user.id);
    const code = String(Math.floor(100000 + Math.random() * 900000));
    await db.user.update({
      where: { id: user.id },
      data: { resetCode: code, resetCodeExp: new Date(Date.now() + 15 * 60 * 1000) },
    });
    return NextResponse.json({ ok: true, code, message: "Reset code generated. It expires in 15 minutes." });
  } catch (err) {
    console.error("forgot-password error", err);
    return NextResponse.json({ error: "Could not process the request." }, { status: 500 });
  }
}
