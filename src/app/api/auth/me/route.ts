import { NextResponse } from "next/server";
import { getSessionUser, publicUser } from "@/lib/auth";
import { ensureSettings } from "@/lib/seed";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ user: null, settings: null });
  }
  const settings = await ensureSettings(user.id);
  return NextResponse.json({
    user: publicUser(user),
    settings: {
      currency: settings.currency,
      dateFormat: settings.dateFormat,
      firstDayOfWeek: settings.firstDayOfWeek,
      defaultPeriod: settings.defaultPeriod,
      theme: settings.theme,
      openingBalance: settings.openingBalance,
    },
  });
}
