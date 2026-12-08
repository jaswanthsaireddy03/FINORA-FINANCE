import { FinoraApp, type InitialAuthData } from "@/components/finora/finora-app";
import { getVerifiedCookieUserId } from "@/lib/auth";
import { db } from "@/lib/db";
import { ensureSettings } from "@/lib/seed";

export const dynamic = "force-dynamic";

export default async function Page() {
  let initialAuth: InitialAuthData = { user: null, settings: null };
  try {
    const userId = await getVerifiedCookieUserId();
    if (userId) {
      const [user, settings] = await Promise.all([
        db.user.findUnique({
          where: { id: userId },
          select: { id: true, name: true, email: true, avatarUrl: true, createdAt: true },
        }),
        ensureSettings(userId),
      ]);
      if (user) {
        initialAuth = {
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            avatarUrl: user.avatarUrl,
            createdAt: user.createdAt.toISOString(),
          },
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
        };
      }
    }
  } catch {
    initialAuth = { user: null, settings: null };
  }
  return <FinoraApp initialAuth={initialAuth} />;
}
