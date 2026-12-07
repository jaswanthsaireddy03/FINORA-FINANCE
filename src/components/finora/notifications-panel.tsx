"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useNotifications, useMarkNotificationsRead, useClearNotifications } from "@/lib/hooks";
import { useFinoraStore, type View } from "@/lib/store";
import { formatDate, relativeTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import {
  Bell,
  CalendarRange,
  Check,
  Coins,
  Landmark,
  PiggyBank,
  Receipt,
  Repeat,
  Trash2,
  TrendingUp,
  TriangleAlert,
  Wallet,
  X,
} from "lucide-react";
import type { AppNotification } from "@/lib/types";

const TYPE_META: Record<string, { icon: typeof Bell; label: string; className: string; view?: View }> = {
  BUDGET: { icon: PiggyBank, label: "Budget", className: "bg-savings/15 text-savings border-savings/30", view: "budget" },
  OVERSPEND: { icon: TriangleAlert, label: "Budget Alert", className: "bg-expense/15 text-expense border-expense/30", view: "budget" },
  RECURRING: { icon: Repeat, label: "Recurring", className: "bg-primary/15 text-primary border-primary/30", view: "dashboard" },
  SUMMARY: { icon: CalendarRange, label: "Summary", className: "bg-primary/15 text-primary border-primary/30", view: "reports" },
  GOAL: { icon: Landmark, label: "Goal", className: "bg-income/15 text-income border-income/30", view: "savings" },
  MILESTONE: { icon: Landmark, label: "Milestone", className: "bg-income/15 text-income border-income/30", view: "savings" },
  SAVINGS: { icon: Coins, label: "Savings", className: "bg-savings/15 text-savings border-savings/30", view: "savings" },
  LOW_BALANCE: { icon: Wallet, label: "Low Balance", className: "bg-expense/15 text-expense border-expense/30", view: "savings" },
  BILL: { icon: Receipt, label: "Bill", className: "bg-savings/15 text-savings border-savings/30", view: "savings" },
  LARGE_EXPENSE: { icon: TriangleAlert, label: "Expense Alert", className: "bg-expense/15 text-expense border-expense/30", view: "transactions" },
  INCOME: { icon: TrendingUp, label: "Income", className: "bg-income/15 text-income border-income/30", view: "transactions" },
};

function NotificationPanelBody({
  unread,
  notifications,
  isLoading,
  isPending,
  isClearing,
  onMarkAllRead,
  onClearAll,
  onSelect,
  onClose,
}: {
  unread: number;
  notifications: AppNotification[];
  isLoading: boolean;
  isPending: boolean;
  isClearing: boolean;
  onMarkAllRead: () => void;
  onClearAll: () => void;
  onSelect: (n: AppNotification, targetView?: View) => void;
  onClose: () => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-card text-card-foreground">
      <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-card px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/15 text-primary">
            <Bell size={15} />
          </span>
          <span className="truncate text-sm font-semibold sm:text-base">Notifications</span>
          {unread > 0 && (
            <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 px-1.5 text-[0.7rem] font-semibold text-primary">
              {unread}
            </span>
          )}
        </div>

        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
          onClick={onClose}
          aria-label="Close notifications"
        >
          <X size={15} />
        </Button>
      </div>

      {notifications.length > 0 && (
        <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/20 px-4 py-2 sm:px-5">
          <div>
            {unread > 0 && (
              <button
                type="button"
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10 transition-colors disabled:opacity-50"
                onClick={onMarkAllRead}
                disabled={isPending || isClearing}
              >
                <Check size={13} />
                <span>Mark all read</span>
              </button>
            )}
          </div>
          <button
            type="button"
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors disabled:opacity-50"
            onClick={onClearAll}
            disabled={isPending || isClearing}
          >
            <Trash2 size={13} />
            <span>{isClearing ? "Clearing…" : "Clear all"}</span>
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 space-y-2 max-md:pb-[calc(1.25rem+env(safe-area-inset-bottom))]">
        {isLoading ? (
          <div className="space-y-2 p-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-16 rounded-xl bg-muted/50 animate-pulse" />
            ))}
          </div>
        ) : notifications.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 px-4 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/12 text-primary border border-primary/25">
              <Bell size={19} />
            </div>
            <p className="mt-3 text-sm font-semibold text-foreground">You&apos;re all caught up!</p>
            <p className="mt-1 max-w-xs text-xs text-muted-foreground leading-relaxed">
              Budget alerts, bill reminders and account updates will appear here.
            </p>
          </div>
        ) : (
          notifications.map((n) => {
            const meta = TYPE_META[n.type] ?? TYPE_META.SUMMARY;
            const Icon = meta.icon;
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => onSelect(n, meta.view)}
                className={cn(
                  "flex w-full min-w-0 items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors",
                  !n.isRead
                    ? "border-primary/35 bg-primary/10 hover:bg-primary/15"
                    : "border-border/60 bg-background/50 hover:bg-muted/60"
                )}
              >
                <span
                  className={cn(
                    "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                    meta.className
                  )}
                >
                  <Icon size={15} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center justify-between gap-2">
                    <span className={cn("text-xs font-semibold truncate", !n.isRead ? "text-primary" : "text-foreground")}>
                      {n.title}
                    </span>
                    <span className="shrink-0 text-[0.65rem] text-muted-foreground" title={formatDate(n.createdAt, "MMM dd, yyyy")}>
                      {relativeTime(n.createdAt)}
                    </span>
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground leading-relaxed break-words">
                    {n.message}
                  </span>
                  <span className="mt-1.5 inline-flex items-center gap-2 text-[0.62rem] text-muted-foreground">
                    <span className="rounded-md border border-border/70 bg-muted/40 px-1.5 py-0.5 font-medium text-foreground/80">
                      {meta.label}
                    </span>
                    <span>{formatDate(n.createdAt, "MMM dd, yyyy")}</span>
                  </span>
                </span>
                {!n.isRead && (
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

export function NotificationsBell({ variant = "desktop" }: { variant?: "mobile" | "desktop" }) {
  const [open, setOpen] = useState(false);
  const { data, isLoading, refetch } = useNotifications();
  const markRead = useMarkNotificationsRead();
  const clearAll = useClearNotifications();
  const setView = useFinoraStore((s) => s.setView);
  const unread = data?.unread ?? 0;
  const notifications = data?.notifications ?? [];

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (nextOpen) void refetch();
  };

  const handleSelect = (n: AppNotification, targetView?: View) => {
    if (!n.isRead) markRead.mutate({ ids: [n.id] });
    if (targetView) setView(targetView);
    setOpen(false);
  };

  const handleClearAll = () => {
    clearAll.mutate(undefined, {
      onSuccess: () => toast.success("All notifications cleared."),
      onError: () => toast.error("Could not clear notifications."),
    });
  };

  const triggerButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="relative"
      aria-label={`Notifications${unread ? ` (${unread} unread)` : ""}`}
    >
      <Bell size={19} />
      {unread > 0 && (
        <span className="absolute -top-0.5 -right-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-expense px-1 text-[0.6rem] font-bold text-white border-2 border-background">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Button>
  );

  const body = (
    <NotificationPanelBody
      unread={unread}
      notifications={notifications}
      isLoading={isLoading}
      isPending={markRead.isPending}
      isClearing={clearAll.isPending}
      onMarkAllRead={() => markRead.mutate({ all: true })}
      onClearAll={handleClearAll}
      onSelect={handleSelect}
      onClose={() => setOpen(false)}
    />
  );

  if (variant === "mobile") {
    return (
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogTrigger asChild>{triggerButton}</DialogTrigger>
        <DialogContent
          showCloseButton={false}
          className="flex w-full flex-col gap-0 overflow-hidden p-0 max-h-[82dvh] border-border bg-card shadow-2xl"
        >
          <DialogTitle className="sr-only">Notifications</DialogTitle>
          <DialogDescription className="sr-only">
            Recent budget alerts, bill reminders, and account notifications.
          </DialogDescription>
          {body}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>{triggerButton}</PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        collisionPadding={16}
        className="z-50 flex max-h-[min(78vh,540px)] w-[420px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-border bg-card p-0 shadow-2xl"
      >
        {body}
      </PopoverContent>
    </Popover>
  );
}
