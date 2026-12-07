import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth";

const schema = z.object({
  email: z.email("Please enter a valid email address").transform((v) => v.toLowerCase().trim()),
  code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit reset code"),
  newPassword: z.string().min(8, "Password must be at least 8 characters").max(100),
});

export async function POST(req: NextRequest) {
  try {
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const { email, code, newPassword } = parsed.data;
    const user = await db.user.findUnique({ where: { email } });
    if (!user || !user.resetCode || !user.resetCodeExp) {
      return NextResponse.json({ error: "Invalid reset code or email." }, { status: 400 });
    }
    if (user.resetCode !== code || user.resetCodeExp.getTime() < Date.now()) {
      return NextResponse.json({ error: "Reset code is invalid or has expired." }, { status: 400 });
    }
    await db.user.update({
      where: { id: user.id },
      data: { passwordHash: hashPassword(newPassword), resetCode: null, resetCodeExp: null },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("reset-password error", err);
    return NextResponse.json({ error: "Could not reset the password." }, { status: 500 });
  }
}
