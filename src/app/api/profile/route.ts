import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { publicUser, requireUser } from "@/lib/auth";

const schema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80).optional(),
  email: z.email("Please enter a valid email address").transform((v) => v.toLowerCase().trim()).optional(),
  avatarUrl: z.string().max(300_000).nullable().optional(), // data URL allowed, capped size
});

export async function PUT(req: NextRequest) {
  const auth = await requireUser();
  if ("response" in auth) return auth.response;

  try {
    const parsed = schema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid input" }, { status: 400 });
    }
    const data = parsed.data;

    if (data.avatarUrl && !data.avatarUrl.startsWith("data:image/")) {
      return NextResponse.json({ error: "Profile picture must be an image." }, { status: 400 });
    }
    if (data.email && data.email !== auth.user.email) {
      const existing = await db.user.findUnique({ where: { email: data.email } });
      if (existing) {
        return NextResponse.json({ error: "That email is already in use." }, { status: 409 });
      }
    }

    const user = await db.user.update({
      where: { id: auth.user.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.email !== undefined ? { email: data.email } : {}),
        ...(data.avatarUrl !== undefined ? { avatarUrl: data.avatarUrl } : {}),
      },
    });
    return NextResponse.json({ user: publicUser(user) });
  } catch (err) {
    console.error("profile error", err);
    return NextResponse.json({ error: "Could not update the profile." }, { status: 500 });
  }
}
