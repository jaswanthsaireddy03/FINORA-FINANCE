"use client";

// Financial Calendar: a month grid of daily income/expense pills with recurring
// markers and a drill-down panel for the selected day. Rendered at the bottom of
// the Dashboard; data comes from /api/calendar and /api/transactions.
import { useMemo, useState } from "react";
import { useCalendar, useTransactions, useSavingsEntries, useTransfers } from "@/lib/hooks";
import { useYocaStore } from "@/lib/store";
import {
  addMonths, daysInMonth, formatMonth, localMonthKey, localTodayKey, parseDateKey,
} from "@/lib/format";
import { SectionCard, useFin } from "@/components/yoca/shared";
import { TransactionsTable } from "@/components/yoca/transactions-table";
import { TransactionDetailsDialog } from "@/components/yoca/transaction-details-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { CalendarDay, Transaction, TxType } from "@/lib/types";
import { ArrowLeftRight, CalendarDays, ChevronLeft, ChevronRight, MousePointerClick, Receipt, Repeat } from "lucide-react";

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

interface RecurringMarker {
  description: string;
  amount: number;
  type: TxType;
}

export function FinancialCalendar() {
  const fin = useFin();
  const [month, setMonth] = useState<string>(() => localMonthKey());
  const [selected, setSelected] = useState<string | null>(null);
  const firstDayOfWeek = useYocaStore((s) => s.settings)?.firstDayOfWeek ?? 1;
  const { data: cal, isLoading } = useCalendar(month);

  const today = localTodayKey();
  const totalDays = daysInMonth(month);
  const firstWeekday = useMemo(() => parseDateKey(`${month}-01`).getUTCDay(), [month]);
  const leading = (firstWeekday - firstDayOfWeek + 7) % 7;
  const trailing = (7 - ((leading + totalDays) % 7)) % 7;
  const weekdayOrder = useMemo(
    () => [0, 1, 2, 3, 4, 5, 6].map((i) => (firstDayOfWeek + i) % 7),
    [firstDayOfWeek]
  );
  const monthLong = formatMonth(month, true).split(" ")[0];

  const recurringByDate = useMemo(() => {
    const map = new Map<string, RecurringMarker[]>();
    for (const r of cal?.recurring ?? []) {
      const list = map.get(r.date) ?? [];
      list.push({ description: r.description, amount: r.amount, type: r.type });
      map.set(r.date, list);
    }
    return map;
  }, [cal]);

  const billsByDate = useMemo(() => {
    const map = new Map<string, { description: string; amount: number }[]>();
    for (const b of cal?.bills ?? []) {
      const list = map.get(b.date) ?? [];
      list.push({ description: b.description, amount: b.amount });
      map.set(b.date, list);
    }
    return map;
  }, [cal]);

  const monthTotals = useMemo(() => {
    let income = 0;
    let expenses = 0;
    let count = 0;
    for (const d of Object.values(cal?.days ?? {})) {
      income += d.income;
      expenses += d.expenses;
      count += d.count;
    }
    return { income, expenses, count };
  }, [cal]);

  const selectedDayInfo = selected ? cal?.days[parseDateKey(selected).getUTCDate()] : undefined;

  const navigate = (delta: number) => {
    setMonth((m) => addMonths(m, delta));
    setSelected(null);
  };
  const goToday = () => {
    setMonth(localMonthKey());
    setSelected(null);
  };
  const selectDay = (key: string) => setSelected((prev) => (prev === key ? null : key));

  const description = monthTotals.count > 0
    ? `${monthTotals.count} transactions this month · ${fin.money(monthTotals.income, { compact: true, decimals: 0 })} in · ${fin.money(monthTotals.expenses, { compact: true, decimals: 0 })} out`
    : "Your daily money map — tap a day to drill in";

  return (
    <SectionCard icon={CalendarDays} title="Financial Calendar" description={description}>
      {isLoading ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-8 w-16" />
          </div>
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {Array.from({ length: 35 }).map((_, i) => <Skeleton key={i} className="min-h-16 rounded-lg" />)}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Month navigation */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => navigate(-1)} aria-label="Previous month">
                <ChevronLeft size={15} />
              </Button>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => navigate(1)} aria-label="Next month">
                <ChevronRight size={15} />
              </Button>
              <p className="ml-1 text-sm font-semibold">{formatMonth(month, true)}</p>
            </div>
            <Button variant="ghost" size="sm" onClick={goToday} disabled={month === localMonthKey()}>
              Today
            </Button>
          </div>

          {/* Weekday header + day grid */}
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5" role="grid" aria-label={`Calendar for ${formatMonth(month, true)}`}>
            {weekdayOrder.map((wd) => (
              <div key={wd} className="pb-1 text-center text-[0.65rem] font-medium text-muted-foreground">
                <span className="hidden sm:inline" aria-hidden="true">{WEEKDAY_LABELS[wd]}</span>
                <span className="sm:hidden" aria-hidden="true">{WEEKDAY_LABELS[wd][0]}</span>
                <span className="sr-only">{WEEKDAY_LABELS[wd]}</span>
              </div>
            ))}
            {Array.from({ length: leading }).map((_, i) => <div key={`lead-${i}`} aria-hidden="true" />)}
            {Array.from({ length: totalDays }).map((_, i) => {
              const day = i + 1;
              const key = `${month}-${String(day).padStart(2, "0")}`;
              const info = cal?.days[day];
              const recs = recurringByDate.get(key) ?? [];
              const bills = billsByDate.get(key) ?? [];
              const isToday = key === today;
              const isSelected = selected === key;
              const hasData = (info?.count ?? 0) > 0 || recs.length > 0 || bills.length > 0;
              const dayIncome = info?.income ?? 0;
              const dayExpenses = info?.expenses ?? 0;
              const daySavingsIn = info?.savingsIn ?? 0;
              const daySavingsOut = info?.savingsOut ?? 0;
              const ariaLabel = `${monthLong} ${day}${info ? `, income ${fin.money(dayIncome, { decimals: 0 })}, expenses ${fin.money(dayExpenses, { decimals: 0 })}` : ", no transactions"}${recs.length > 0 ? `, ${recs.length} recurring scheduled` : ""}`;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => selectDay(key)}
                  aria-label={ariaLabel}
                  aria-pressed={isSelected}
                  className={cn(
                    "relative flex min-h-16 flex-col items-stretch gap-1 rounded-lg border p-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                    hasData ? "border-border bg-card shadow-sm" : "border-border/40 bg-muted/10",
                    !isSelected && "hover:border-primary/40 hover:bg-primary/5",
                    isSelected && "border-primary/40 bg-primary/12 shadow-none",
                    isToday && "ring-1 ring-primary"
                  )}
                >
                  <span className={cn("text-[0.68rem] leading-none", isToday ? "font-bold text-primary" : "font-medium text-foreground/80")}>
                    {day}
                  </span>
                  {(dayIncome > 0 || dayExpenses > 0 || daySavingsIn > 0 || daySavingsOut > 0) && (
                    <span className="flex flex-col gap-0.5">
                      {dayIncome > 0 && (
                        <span className="w-full truncate rounded-full bg-income/12 px-1 py-0.5 text-center text-[0.58rem] font-semibold leading-none text-income yoca-numeric">
                          +{fin.money(dayIncome, { compact: true, decimals: 0 })}
                        </span>
                      )}
                      {dayExpenses > 0 && (
                        <span className="w-full truncate rounded-full bg-expense/12 px-1 py-0.5 text-center text-[0.58rem] font-semibold leading-none text-expense yoca-numeric">
                          −{fin.money(dayExpenses, { compact: true, decimals: 0 })}
                        </span>
                      )}
                      {daySavingsIn > 0 && (
                        <span className="w-full truncate rounded-full bg-savings/12 px-1 py-0.5 text-center text-[0.58rem] font-semibold leading-none text-savings yoca-numeric" title="Savings deposited">
                          ↑{fin.money(daySavingsIn, { compact: true, decimals: 0 })}
                        </span>
                      )}
                      {daySavingsOut > 0 && (
                        <span className="w-full truncate rounded-full bg-savings/12 px-1 py-0.5 text-center text-[0.58rem] font-semibold leading-none text-savings/80 yoca-numeric" title="Savings withdrawn">
                          ↓{fin.money(daySavingsOut, { compact: true, decimals: 0 })}
                        </span>
                      )}
                    </span>
                  )}
                  {(recs.length > 0 || bills.length > 0 || (info?.transfers ?? 0) > 0) && (
                    <span className="absolute right-1 top-1 flex items-center gap-0.5" aria-hidden="true">
                      {(info?.transfers ?? 0) > 0 && (
                        <span title={`${info?.transfers} account transfer${(info?.transfers ?? 0) === 1 ? "" : "s"}`} className="text-primary/70">
                          <ArrowLeftRight size={9} />
                        </span>
                      )}
                      {bills.slice(0, 2).map((b, idx) => (
                        <span key={`${b.description}-${idx}`} title={`Bill due: ${b.description}`} className="text-savings">
                          <Receipt size={9} />
                        </span>
                      ))}
                      {recs.slice(0, 2).map((r, idx) => (
                        <span key={`${r.description}-${idx}`} title={`Recurring: ${r.description}`} className="text-primary/70">
                          <Repeat size={9} />
                        </span>
                      ))}
                    </span>
                  )}
                </button>
              );
            })}
            {Array.from({ length: trailing }).map((_, i) => <div key={`trail-${i}`} aria-hidden="true" />)}
          </div>

          {/* Legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[0.68rem] text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-income" aria-hidden="true" /> Income
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-expense" aria-hidden="true" /> Expenses
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-savings" aria-hidden="true" /> Savings in / out
            </span>
            <span className="flex items-center gap-1.5">
              <Repeat size={11} className="text-primary" aria-hidden="true" /> Recurring due
            </span>
            <span className="flex items-center gap-1.5">
              <Receipt size={11} className="text-savings" aria-hidden="true" /> Bill due
            </span>
            <span className="flex items-center gap-1.5">
              <ArrowLeftRight size={11} className="text-primary" aria-hidden="true" /> Transfer
            </span>
          </div>

          {/* Selected-day drill-down */}
          {selected ? (
            <DayPanel day={selected} info={selectedDayInfo} />
          ) : (
            <div className="border-t border-border/60 pt-4">
              <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-5 text-center text-sm text-muted-foreground">
                <MousePointerClick size={14} className="shrink-0 text-primary" aria-hidden="true" />
                Select a day to see its transactions.
              </div>
            </div>
          )}
        </div>
      )}
    </SectionCard>
  );
}

// ---------- selected-day panel ----------

function DayPanel({ day, info }: { day: string; info?: CalendarDay }) {
  const fin = useFin();
  const [viewTx, setViewTx] = useState<Transaction | null>(null);
  const { data, isLoading } = useTransactions({ from: day, to: day, limit: 100, sortBy: "date", order: "desc" });
  const { data: savingsData } = useSavingsEntries({ from: day, to: day, sortBy: "date", order: "desc", limit: 50 });
  const { data: transfersData } = useTransfers({ from: day, to: day });
  const count = data?.total ?? info?.count ?? 0;
  const savingsEntries = savingsData?.entries ?? [];
  const transfers = (transfersData?.transfers ?? []).filter((t) => t.status === "COMPLETED");

  return (
    <div className="space-y-3 border-t border-border/60 pt-4">
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold">Activity on {fin.date(day)}</h4>
        <Badge variant="secondary" className="rounded-full bg-primary/12 text-primary border-primary/25 font-medium">
          {count} transaction{count === 1 ? "" : "s"}
        </Badge>
        {info && info.income > 0 && (
          <span className="text-xs font-medium yoca-numeric text-income">+{fin.money(info.income)}</span>
        )}
        {info && info.expenses > 0 && (
          <span className="text-xs font-medium yoca-numeric text-expense">−{fin.money(info.expenses)}</span>
        )}
        {info && (info.savingsIn ?? 0) > 0 && (
          <span className="text-xs font-medium yoca-numeric text-savings">↑{fin.money(info.savingsIn)} saved</span>
        )}
        {info && (info.savingsOut ?? 0) > 0 && (
          <span className="text-xs font-medium yoca-numeric text-savings/80">↓{fin.money(info.savingsOut)} withdrawn</span>
        )}
      </div>

      {/* Savings + transfers for this day (compact lists) */}
      {(savingsEntries.length > 0 || transfers.length > 0) && (
        <div className="space-y-2 rounded-xl border border-border/70 bg-muted/15 p-3">
          {savingsEntries.map((e) => (
            <div key={e.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate">
                <span className="font-medium">{e.description}</span>
                <span className="text-muted-foreground"> · savings {e.type === "DEPOSIT" ? "deposited to" : "withdrawn from"} {e.account.name}</span>
              </span>
              <span className={cn("shrink-0 font-semibold yoca-numeric", e.type === "DEPOSIT" ? "text-income" : "text-expense")}>
                {e.type === "DEPOSIT" ? "+" : "−"}{fin.money(e.amount)}
              </span>
            </div>
          ))}
          {transfers.map((t) => (
            <div key={t.id} className="flex items-center justify-between gap-2 text-xs">
              <span className="min-w-0 truncate">
                <span className="font-medium">{t.description}</span>
                <span className="text-muted-foreground"> · transfer {t.fromName} → {t.toName}</span>
              </span>
              <span className="shrink-0 font-semibold yoca-numeric text-primary">{fin.money(t.amount)}</span>
            </div>
          ))}
        </div>
      )}

      <TransactionsTable
        transactions={data?.transactions ?? []}
        loading={isLoading}
        onView={setViewTx}
        emptyTitle="No transactions on this day"
        emptyDescription="This day is empty in your ledger — pick another day to inspect it."
      />
      <TransactionDetailsDialog transaction={viewTx} open={!!viewTx} onOpenChange={(o) => !o && setViewTx(null)} />
    </div>
  );
}
