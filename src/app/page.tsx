import { FinoraApp, type InitialAuthData } from "@/components/finora/finora-app";
import { getSessionUser } from "@/lib/auth";
import { ensureSettings } from "@/lib/seed";

export const dynamic = "force-dynamic";

export default async function Page() {
  let initialAuth: InitialAuthData = { user: null, settings: null };
  try {
    const user = await getSessionUser();
    if (user) {
      const settings = await ensureSettings(user.id);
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
  } catch {
    initialAuth = { user: null, settings: null };
  }
  return <FinoraApp initialAuth={initialAuth} />;
}
