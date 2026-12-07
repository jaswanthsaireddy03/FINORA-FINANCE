import { NextResponse } from "next/server";
import { getSessionUser, publicUser } from "@/lib/auth";
import { ensureSettings } from "@/lib/seed";

export async function GET() {
  const user = await getSessionUser();
  // Session state must never be served from any HTTP cache: a stale
  // { user: null } response would break the post-login session verification.
  const noStore = { "Cache-Control": "no-store, max-age=0" };
  if (!user) {
    return NextResponse.json({ user: null, settings: null }, { headers: noStore });
  }
  const settings = await ensureSettings(user.id);
  return NextResponse.json(
    {
      user: publicUser(user),
      settings: {
        currency: settings.currency,
        dateFormat: settings.dateFormat,
        firstDayOfWeek: settings.firstDayOfWeek,
        defaultPeriod: settings.defaultPeriod,
        theme: settings.theme,
        openingBalance: settings.openingBalance,
        lowBalanceThreshold: settings.lowBalanceThreshold,
        largeExpenseThreshold: settings.largeExpenseThreshold,
        savingsDropPercent: settings.savingsDropPercent,
      },
    },
    { headers: noStore }
  );
}
