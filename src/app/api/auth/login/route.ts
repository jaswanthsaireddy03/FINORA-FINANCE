import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { publicUser, setSessionCookie, verifyPassword } from "@/lib/auth";
import { ensureSettings } from "@/lib/seed";

const schema = z.object({
  email: z.email("Please enter a valid email address").transform((v) => v.toLowerCase().trim()),
  password: z.string().min(1, "Please enter your password"),
});

export async function POST(req: NextRequest) {
  try {
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const { email, password } = parsed.data;

    const user = await db.user.findUnique({ where: { email } });
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return NextResponse.json({ error: "Invalid email or password" }, { status: 401 });
    }

    const settings = await ensureSettings(user.id);
    await setSessionCookie(user.id);
    return NextResponse.json({ user: publicUser(user), settings }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (err) {
    console.error("login error", err);
    return NextResponse.json({ error: "Sign in failed. Please try again." }, { status: 500 });
  }
}
