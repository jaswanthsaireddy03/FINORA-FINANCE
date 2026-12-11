"use client";

// Shared FINORA UI primitives used across every module.
import { useMemo } from "react";
import { useFinoraStore } from "@/lib/store";
import { formatDate, formatMoney } from "@/lib/format";
import type { Category, TxType } from "@/lib/types";
import {
  BadgeIndianRupee, Briefcase, Building2, Bus, CircleDollarSign, Clapperboard, Droplets, Gift,
  GraduationCap, HeartPulse, Home, KeyRound, Landmark, Laptop, Percent, PiggyBank, Plane, Repeat, Shield,
  ShoppingCart, ShoppingBag, Sparkles, TrendingUp, Utensils, Users, Wallet, Wifi, Zap, PieChart,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

// ---------- category icons ----------

const ICONS: Record<string, LucideIcon> = {
  Briefcase, Laptop, Building2, TrendingUp, Percent, KeyRound, Gift, CircleDollarSign,
  Utensils, ShoppingCart, Bus, ShoppingBag, Home, Zap, Droplets, Wifi, HeartPulse,
  GraduationCap, Clapperboard, Plane, Landmark, Shield, Sparkles, Repeat, Users, Wallet, PiggyBank,
};

const FALLBACK_ICON: Record<TxType, LucideIcon> = { INCOME: BadgeIndianRupee, EXPENSE: Wallet };

export function CategoryIcon({ category, size = 16, className }: { category: Pick<Category, "name" | "type">; size?: number; className?: string }) {
  const Icon =
    ICONS[`${category.type}:${category.name}`] ??
    (category.name === "Savings" ? PiggyBank : undefined) ??
    FALLBACK_ICON[category.type];
  return <Icon size={size} className={className} aria-hidden="true" />;
}

export function CategoryBadge({ category, size = 14 }: { category: Pick<Category, "name" | "type" | "color">; size?: number }) {
  const color = category.color ?? "#64748b";
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium max-w-full"
      style={{ backgroundColor: `${color}1f`, color, borderColor: `${color}33` }}
    >
      <CategoryIcon category={category} size={size} className="shrink-0" />
      <span className="truncate">{category.name}</span>
    </span>
  );
}

// ---------- money / date formatting bound to user settings ----------

export function useFin() {
  const settings = useFinoraStore((s) => s.settings);
  return useMemo(
    () => ({
      currency: settings?.currency ?? "INR",
      money: (amount: number, opts?: Parameters<typeof formatMoney>[2]) =>
        formatMoney(amount, settings?.currency ?? "INR", opts),
      date: (d: string | Date) => formatDate(d, settings?.dateFormat ?? "MMM dd, yyyy"),
    }),
    [settings]
  );
}

// ---------- transaction display ----------

export function TxAmount({ type, amount, className }: { type: TxType; amount: number; className?: string }) {
  const currency = useFinoraStore((s) => s.settings?.currency) ?? "INR";
  return (
    <span className={cn("finora-numeric font-semibold tabular-nums", type === "INCOME" ? "text-income" : "text-expense", className)}>
      {type === "INCOME" ? "+" : "−"}
      {formatMoney(amount, currency)}
    </span>
  );
}

export function TxTypeBadge({ type }: { type: TxType }) {
  return (
    <Badge
      variant="secondary"
      className={cn(
        "gap-1 rounded-full px-2.5 font-medium",
        type === "INCOME" ? "bg-income/12 text-income border-income/25" : "bg-expense/12 text-expense border-expense/25"
      )}
    >
      {type === "INCOME" ? "Income" : "Expense"}
    </Badge>
  );
}

// ---------- cards ----------

const ACCENTS = {
  cyan: { icon: "bg-primary/12 text-primary border-primary/25", bar: "bg-primary" },
  green: { icon: "bg-income/12 text-income border-income/25", bar: "bg-income" },
  red: { icon: "bg-expense/12 text-expense border-expense/25", bar: "bg-expense" },
  amber: { icon: "bg-savings/12 text-savings border-savings/25", bar: "bg-savings" },
} as const;

export type StatAccent = keyof typeof ACCENTS;

export function StatCard({
  title, icon: Icon, value, sub, accent = "cyan", badge, action, loading, className,
}: {
  title: string;
  icon: LucideIcon;
  value: string;
  sub?: React.ReactNode;
  accent?: StatAccent;
  badge?: React.ReactNode;
  action?: React.ReactNode;
  loading?: boolean;
  className?: string;
}) {
  const a = ACCENTS[accent];
  return (
    <Card className={cn("relative overflow-hidden finora-card-glow max-sm:py-0", className)}>
      <span className={cn("absolute inset-x-0 top-0 h-0.5", a.bar)} aria-hidden="true" />
      {/* Mobile (<640px): the icon chip floats beside the TITLE (absolute) so
       * the amount below gets the full card width — full numbers like
       * ₹1,23,456.78 never truncate. Desktop (sm+) keeps the original
       * side-by-side layout, pixel-identical. */}
      <CardContent className="p-3 sm:p-5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="pr-8 text-[0.65rem] leading-snug font-medium uppercase tracking-wider text-muted-foreground sm:pr-0 sm:text-[0.7rem]">{title}</p>
            {loading ? (
              <Skeleton className="mt-2 h-7 w-24 sm:mt-2.5 sm:h-8 sm:w-32" />
            ) : (
              <p className="mt-1.5 text-[1rem] leading-tight font-bold finora-numeric truncate sm:text-2xl" title={value}>{value}</p>
            )}
            {(sub || badge) && (
              <div className="mt-2 flex flex-wrap items-center gap-1 text-[0.68rem] text-muted-foreground sm:mt-2.5 sm:gap-2 sm:text-xs">
                {badge}
                {sub}
              </div>
            )}
          </div>
          <div
            className={cn(
              "flex shrink-0 items-center justify-center rounded-lg border sm:rounded-xl",
              "max-sm:absolute max-sm:right-3.5 max-sm:top-3.5 max-sm:h-7 max-sm:w-7 sm:h-10 sm:w-10",
              a.icon
            )}
          >
            <Icon size={14} className="sm:hidden" aria-hidden="true" />
            <Icon size={18} className="hidden sm:block" aria-hidden="true" />
          </div>
        </div>
        {action && <div className="mt-3 border-t border-border/70 pt-3 sm:mt-3.5 sm:pt-3.5">{action}</div>}
      </CardContent>
    </Card>
  );
}

export function SectionCard({
  title, description, actions, children, className, contentClassName, icon: Icon,
}: {
  title: string;
  /** Accepts a node so sections can ship a compact mobile subtitle next to the
   * desktop string (both render inside the same <p>; sm+ output unchanged). */
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  contentClassName?: string;
  icon?: LucideIcon;
}) {
  return (
    <Card className={cn("min-w-0 overflow-hidden finora-card-glow max-sm:gap-2 max-sm:py-3.5", className)}>
      {/* Mobile (<640px): long titles + action buttons wrap onto separate lines
       * instead of squeezing each other, and the content inset is 16px so list
       * cards keep their width; sm+ layout is unchanged. */}
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-3 max-sm:flex-wrap max-sm:px-4 max-sm:pb-2 sm:pb-4">
        <div className="flex min-w-0 flex-1 items-center gap-3 max-sm:basis-full">
          {Icon && (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary border border-primary/20">
              <Icon size={17} aria-hidden="true" />
            </div>
          )}
          <div className="min-w-0">
            <CardTitle className="truncate text-[0.95rem] font-semibold sm:text-base">{title}</CardTitle>
            {description && <p className="mt-0.5 truncate text-xs text-muted-foreground">{description}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center justify-end gap-1.5 max-sm:w-full max-sm:justify-start sm:gap-2">{actions}</div>}
      </CardHeader>
      <CardContent className={cn("pt-0 max-sm:px-4", contentClassName)}>{children}</CardContent>
    </Card>
  );
}

// ---------- empty state ----------

export function EmptyState({
  icon: Icon = PieChart, title, description, action, className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-8 text-center sm:px-6 sm:py-10", className)}>
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary border border-primary/20">
        <Icon size={20} aria-hidden="true" />
      </div>
      <p className="mt-3.5 text-sm font-semibold">{title}</p>
      {description && <p className="mt-1 text-xs text-muted-foreground max-w-sm leading-relaxed">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

// ---------- confirm dialog ----------

export function ConfirmDialog({
  open, onOpenChange, title, description, confirmLabel = "Delete", destructive = true, onConfirm, loading,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  loading?: boolean;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={loading}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={loading}
            onClick={(e) => {
              e.preventDefault();
              onConfirm();
            }}
            className={destructive ? "bg-destructive text-white hover:bg-destructive/90" : undefined}
          >
            {loading ? "Working…" : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ---------- delta badge ----------

export function DeltaBadge({ current, previous, invert = false }: { current: number; previous: number; invert?: boolean }) {
  if (previous === 0 && current === 0) return null;
  if (previous === 0) {
    return (
      <Badge variant="secondary" className="rounded-full bg-primary/12 text-primary border-primary/25 font-medium">
        New this month
      </Badge>
    );
  }
  const delta = ((current - previous) / Math.abs(previous)) * 100;
  if (!Number.isFinite(delta)) return null;
  const positive = delta >= 0;
  const good = invert ? !positive : positive;
  return (
    <Badge
      variant="secondary"
      className={cn(
        "rounded-full gap-1 font-medium",
        good ? "bg-income/12 text-income border-income/25" : "bg-expense/12 text-expense border-expense/25"
      )}
    >
      {positive ? "▲" : "▼"} {Math.abs(delta).toFixed(0)}% vs last month
    </Badge>
  );
}
