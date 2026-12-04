"use client";

import { useMemo } from "react";
import { useAccountDetail } from "@/lib/hooks";
import type { BankAccountInfo } from "@/lib/types";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { EmptyState, useFin } from "@/components/finora/shared";
import { ACCOUNT_TYPE_LABELS, ACCOUNT_PURPOSE_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ArrowDownLeft, ArrowUpRight, Building2, Landmark, Repeat, Wallet } from "lucide-react";

const KIND_META: Record<string, { label: string; icon: typeof ArrowDownLeft; className: string }> = {
  INCOME: { label: "Income", icon: ArrowDownLeft, className: "bg-income/10 text-income" },
  EXPENSE: { label: "Expense", icon: ArrowUpRight, className: "bg-expense/10 text-expense" },
  TRANSFER_IN: { label: "Transfer in", icon: ArrowDownLeft, className: "bg-primary/10 text-primary" },
  TRANSFER_OUT: { label: "Transfer out", icon: ArrowUpRight, className: "bg-primary/10 text-primary" },
  SAVINGS_IN: { label: "Savings in", icon: ArrowDownLeft, className: "bg-savings/10 text-savings" },
  SAVINGS_OUT: { label: "Savings out", icon: ArrowUpRight, className: "bg-savings/10 text-savings" },
  GOAL: { label: "Goal", icon: Wallet, className: "bg-savings/10 text-savings" },
};

/** Account detail: derived balance, credits/debits, the merged movement ledger
 *  (income, expenses, transfers, savings entries) and a 6-month flow series. */
export function AccountDetailDialog({
  account,
  open,
  onOpenChange,
}: {
  account: BankAccountInfo | null;
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const fin = useFin();
  const { data, isLoading } = useAccountDetail(open ? account?.id ?? null : null);

  const movements = useMemo(() => data?.movements ?? [], [data]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92dvh] w-full flex-col gap-0 overflow-hidden p-0 sm:max-h-[88vh] sm:w-[560px] sm:max-w-[560px]">
        <DialogHeader className="border-b border-border/70 px-5 pt-5 pb-4 sm:px-6">
          <DialogTitle className="flex items-center gap-2.5 pr-8">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border bg-primary/12 text-primary border-primary/25">
              <Landmark size={17} />
            </span>
            <span className="min-w-0 truncate">{account?.name ?? "Account"}</span>
          </DialogTitle>
          <DialogDescription className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-relaxed">
            {account?.bankName ? <span className="inline-flex items-center gap-1"><Building2 size={12} /> {account.bankName}</span> : null}
            {account && <span>· {ACCOUNT_TYPE_LABELS[account.type]}</span>}
            {account && <span>· {ACCOUNT_PURPOSE_LABELS[account.purpose]}</span>}
            {account?.last4 ? <span className="finora-numeric">· •••• {account.last4}</span> : null}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
          {/* Stats */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-border/70 bg-muted/25 p-3">
              <p className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">Balance</p>
              {isLoading ? <Skeleton className="mt-1.5 h-6 w-20" /> : (
                <p className={cn("mt-1 text-sm font-bold finora-numeric sm:text-base", (data?.balance ?? 0) < 0 && "text-destructive")}>
                  {fin.money(data?.balance ?? account?.balance ?? 0, { compact: true })}
                </p>
              )}
            </div>
            <div className="rounded-xl border border-border/70 bg-muted/25 p-3">
              <p className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">Total Credits</p>
              {isLoading ? <Skeleton className="mt-1.5 h-6 w-20" /> : (
                <p className="mt-1 text-sm font-bold finora-numeric text-income sm:text-base">{fin.money(data?.credits ?? 0, { compact: true })}</p>
              )}
            </div>
            <div className="rounded-xl border border-border/70 bg-muted/25 p-3">
              <p className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">Total Debits</p>
              {isLoading ? <Skeleton className="mt-1.5 h-6 w-20" /> : (
                <p className="mt-1 text-sm font-bold finora-numeric text-expense sm:text-base">{fin.money(data?.debits ?? 0, { compact: true })}</p>
              )}
            </div>
          </div>

          {/* 6-month flow mini series */}
          {data && data.monthly.length > 0 && (
            <div className="mt-4 rounded-xl border border-border/70 bg-muted/15 p-3.5">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Last 6 months</p>
              <div className="mt-3 flex items-end justify-between gap-1.5" aria-hidden="true">
                {data.monthly.map((m) => {
                  const max = Math.max(...data.monthly.map((x) => Math.max(x.credits, x.debits)), 1);
                  return (
                    <div key={m.month} className="flex min-w-0 flex-1 flex-col items-center gap-1.5" title={`${m.label}: +${fin.money(m.credits)} / −${fin.money(m.debits)}`}>
                      <div className="flex h-16 w-full items-end justify-center gap-1">
                        <div className="w-2.5 rounded-t bg-income/70" style={{ height: `${Math.max(4, (m.credits / max) * 100)}%` }} />
                        <div className="w-2.5 rounded-t bg-expense/70" style={{ height: `${Math.max(4, (m.debits / max) * 100)}%` }} />
                      </div>
                      <span className="truncate text-[0.6rem] text-muted-foreground">{m.label.split(" ")[0]}</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 flex items-center justify-center gap-4 text-[0.62rem] text-muted-foreground">
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-income/70" /> credits</span>
                <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-expense/70" /> debits</span>
              </div>
            </div>
          )}

          {/* Merged movement ledger */}
          <div className="mt-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Recent Activity</p>
            <div className="mt-2 rounded-xl border border-border/70 bg-muted/15">
              {isLoading ? (
                <div className="space-y-2 p-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</div>
              ) : movements.length === 0 ? (
                <EmptyState icon={Repeat} title="No activity yet" description="Income, expenses, transfers and savings entries for this account will appear here." className="py-8" />
              ) : (
                <div className="max-h-[300px] overflow-y-auto divide-y divide-border/60">
                  {movements.map((m) => {
                    const meta = KIND_META[m.kind] ?? KIND_META.INCOME;
                    return (
                      <div key={m.id} className="flex items-center gap-3 px-3.5 py-2.5">
                        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", meta.className)}>
                          <meta.icon size={14} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{m.description}</p>
                          <p className="mt-0.5 truncate text-[0.68rem] text-muted-foreground">
                            {formatDate(m.date, "MMM dd, yyyy")} · {meta.label}{m.counterName ? ` · ${m.counterName}` : ""}
                          </p>
                        </div>
                        <span className={cn("shrink-0 text-sm font-semibold finora-numeric", m.amount >= 0 ? "text-income" : "text-expense")}>
                          {m.amount >= 0 ? "+" : "−"}{fin.money(Math.abs(m.amount))}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border/70 bg-background px-5 py-4 sm:px-6 max-md:pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <div className="min-w-0 text-xs text-muted-foreground">
            {account?.isSavings && <Badge className="rounded-full bg-savings/12 text-savings border-savings/25 text-[0.62rem]">Savings account</Badge>}
            {!account?.isSavings && account && <Badge variant="secondary" className="rounded-full text-[0.62rem]">{ACCOUNT_TYPE_LABELS[account.type]}</Badge>}
          </div>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-lg border border-border px-4 py-2 text-sm font-semibold transition-colors hover:bg-muted"
          >
            Close
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
