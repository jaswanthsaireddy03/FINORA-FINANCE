"use client";

import { useNotifications, useMarkNotificationsRead } from "@/lib/hooks";
import { useFinoraStore, type View } from "@/lib/store";
import { relativeTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { Bell, Check, Coins, Landmark, PiggyBank, Receipt, Repeat, CalendarRange, TriangleAlert, Wallet } from "lucide-react";
import type { AppNotification } from "@/lib/types";

const TYPE_META: Record<AppNotification["type"], { icon: typeof Bell; className: string; view?: View }> = {
  BUDGET: { icon: PiggyBank, className: "bg-savings/12 text-savings border-savings/25", view: "budget" },
  OVERSPEND: { icon: TriangleAlert, className: "bg-expense/12 text-expense border-expense/25", view: "budget" },
  RECURRING: { icon: Repeat, className: "bg-primary/12 text-primary border-primary/25", view: "dashboard" },
  SUMMARY: { icon: CalendarRange, className: "bg-primary/12 text-primary border-primary/25", view: "reports" },
  GOAL: { icon: Landmark, className: "bg-income/12 text-income border-income/25", view: "savings" },
  SAVINGS: { icon: Coins, className: "bg-savings/12 text-savings border-savings/25", view: "savings" },
  LOW_BALANCE: { icon: Wallet, className: "bg-expense/12 text-expense border-expense/25", view: "savings" },
  BILL: { icon: Receipt, className: "bg-savings/12 text-savings border-savings/25", view: "savings" },
  LARGE_EXPENSE: { icon: TriangleAlert, className: "bg-expense/12 text-expense border-expense/25", view: "transactions" },
};

export function NotificationsBell() {
  const { data, isLoading } = useNotifications();
  const markRead = useMarkNotificationsRead();
  const setView = useFinoraStore((s) => s.setView);
  const unread = data?.unread ?? 0;
  const notifications = data?.notifications ?? [];

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`}>
          <Bell size={19} />
          {unread > 0 && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-expense px-1 text-[0.6rem] font-bold text-white border-2 border-background">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-90 sm:w-96 p-0">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <p className="text-sm font-semibold">Notifications</p>
          {unread > 0 && (
            <button
              type="button"
              className="text-xs text-primary hover:underline inline-flex items-center gap-1"
              onClick={() => markRead.mutate({ all: true })}
              disabled={markRead.isPending}
            >
              <Check size={12} /> Mark all read
            </button>
          )}
        </div>
        <ScrollArea className="max-h-96">
          <div className="p-2">
            {isLoading ? (
              <div className="space-y-2 p-2">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-16 rounded-lg bg-muted/50 animate-pulse" />
                ))}
              </div>
            ) : notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-10 text-center">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary border border-primary/20">
                  <Bell size={17} />
                </div>
                <p className="mt-3 text-sm font-medium">No notifications yet</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Budget alerts, recurring reminders and monthly summaries will appear here.
                </p>
              </div>
            ) : (
              notifications.map((n) => {
                const meta = TYPE_META[n.type] ?? TYPE_META.SUMMARY;
                return (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      if (!n.isRead) markRead.mutate({ ids: [n.id] });
                      if (meta.view) setView(meta.view);
                    }}
                    className={cn(
                      "flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-muted/60",
                      !n.isRead && "bg-primary/6"
                    )}
                  >
                    <span className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border", meta.className)}>
                      <meta.icon size={14} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className={cn("text-xs font-semibold truncate", !n.isRead && "text-primary")}>{n.title}</span>
                        <span className="shrink-0 text-[0.65rem] text-muted-foreground">{relativeTime(n.createdAt)}</span>
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground leading-relaxed">{n.message}</span>
                    </span>
                    {!n.isRead && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
                  </button>
                );
              })
            )}
          </div>
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );
}
