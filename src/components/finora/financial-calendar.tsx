"use client";

// Financial Calendar: a month grid of daily activity pills with recurring/bill
// markers and a drill-down for the selected day.
//
// Desktop (sm+, ≥640px): pixel-identical to the original layout — same pills,
// same formatting, same inline drill-down panel.
//
// Mobile (<640px):
//  - Day cells use an ultra-compact amount formatter (₹500 / ₹1,500 / ₹12.5K /
//    ₹1.2L) so amounts are ALWAYS fully readable — never "…" — with the
//    currency symbol kept visible.
//  - Cells show at most two indicator pills plus a "+N more" hint instead of
//    squeezing every indicator into the cell.
//  - Tapping a day opens a bottom sheet with the day's summary (income,
//    expenses, savings in/out, net) and every record at full amounts, anchored
//    above the mobile tab bar with independent scrolling.
import { useEffect, useMemo, useState } from "react";
import { useCalendar, useTransactions, useSavingsEntries, useTransfers } from "@/lib/hooks";
import { useFinoraStore } from "@/lib/store";
import {
  addMonths, daysInMonth, formatMonth, getCurrencySymbol, localMonthKey, localTodayKey, parseDateKey,
} from "@/lib/format";
import { SectionCard, useFin, CategoryIcon } from "@/components/finora/shared";
import { TransactionsTable } from "@/components/finora/transactions-table";
import { TransactionDetailsDialog } from "@/components/finora/transaction-details-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { CalendarDay, RecurringType, SavingsEntry, Transaction } from "@/lib/types";
import {
  ArrowLeftRight, CalendarDays, ChevronLeft, ChevronRight, MousePointerClick, PiggyBank,
  Receipt, Repeat,
} from "lucide-react";

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

interface RecurringMarker {
  description: string;
  amount: number;
  type: RecurringType;
}

/** True below the sm breakpoint (640px) — the width where calendar cells are
 * too narrow for full amounts and the drill-down becomes a bottom sheet. */
function useCompactCalendar(): boolean {
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia("(max-width: 639px)");
    const update = () => setCompact(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, []);
  return compact;
}

/** Ultra-compact amount for calendar day cells on mobile. Keeps the currency
 * symbol, fits ~30px of text and never needs an ellipsis:
 *   500 → ₹500 · 1,500 → ₹1,500 · 12,500 → ₹12.5K · 1,20,000 → ₹1.2L · Cr … */
function cellMoney(amount: number, currency: string): string {
  const abs = Math.abs(amount);
  const sym = getCurrencySymbol(currency);
  if (abs < 10000) return `${sym}${Math.round(abs).toLocaleString("en-IN")}`;
  const units: [number, string][] = [
    [10000000, "Cr"],
    [100000, "L"],
    [1000, "K"],
  ];
  const [div, suffix] = units.find(([v]) => abs >= v)!;
  const scaled = abs / div;
  const num = scaled >= 99.95 ? Math.round(scaled) : Math.round(scaled * 10) / 10;
  return `${sym}${num}${suffix}`;
}

export function FinancialCalendar({ month, onMonthChange }: { month: string; onMonthChange: (month: string) => void }) {
  const fin = useFin();
  // The calendar month is controlled by the dashboard's date filter: navigating
  // here re-scopes the whole dashboard (and vice versa), so every widget on
  // the page stays in sync with one selected period.
  const [selected, setSelected] = useState<string | null>(null);
  const isCompact = useCompactCalendar();
  const firstDayOfWeek = useFinoraStore((s) => s.settings)?.firstDayOfWeek ?? 1;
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
    onMonthChange(addMonths(month, delta));
    setSelected(null);
  };
  const goToday = () => {
    onMonthChange(localMonthKey());
    setSelected(null);
  };
  const selectDay = (key: string) => setSelected((prev) => (prev === key ? null : key));

  // Header subtitle: the full sentence is kept on desktop; on narrow screens a
  // compact variant with abbreviated amounts replaces it (no mid-amount "…").
  const description = monthTotals.count > 0
    ? (
        <>
          <span className="sm:hidden">
            {monthTotals.count} txns · {cellMoney(monthTotals.income, fin.currency)} in · {cellMoney(monthTotals.expenses, fin.currency)} out
          </span>
          <span className="hidden sm:inline">
            {monthTotals.count} transactions this month · {fin.money(monthTotals.income, { compact: true, decimals: 0 })} in · {fin.money(monthTotals.expenses, { compact: true, decimals: 0 })} out
          </span>
        </>
      )
    : "Your daily money map — tap a day to drill in";

  return (
    <SectionCard icon={CalendarDays} title="Financial Calendar" description={description}>
      {isLoading ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <Skeleton className="h-8 w-44" />
            <Skeleton className="h-8 w-16" />
          </div>
          <div className="grid grid-cols-7 gap-0.5 sm:gap-1.5">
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

          {/* Weekday header + day grid.
           * Mobile: 2px gutters + 2px cell insets so a full compact amount
           * (e.g. "+₹12.5K") fits at every phone width ≥320px without ellipsis.
           * sm+: original spacing, untouched. */}
          <div className="grid grid-cols-7 gap-0.5 sm:gap-1.5" role="grid" aria-label={`Calendar for ${formatMonth(month, true)}`}>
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

              // Aggregated indicator pills in priority order (income → expense
              // → savings). Desktop shows all; mobile caps at two + "+N more".
              const pills: {
                key: string; mobileSign: string; desktopSign: string; amount: number;
                className: string; title: string;
              }[] = [];
              if (dayIncome > 0) pills.push({
                key: "in", mobileSign: "+", desktopSign: "+", amount: dayIncome,
                className: "bg-income/12 text-income", title: "Income",
              });
              if (dayExpenses > 0) pills.push({
                key: "exp", mobileSign: "−", desktopSign: "−", amount: dayExpenses,
                className: "bg-expense/12 text-expense", title: "Expenses",
              });
              if (daySavingsIn > 0) pills.push({
                key: "sav-in", mobileSign: "+", desktopSign: "↑", amount: daySavingsIn,
                className: "bg-savings/12 text-savings", title: "Savings deposited",
              });
              if (daySavingsOut > 0) pills.push({
                key: "sav-out", mobileSign: "−", desktopSign: "↓", amount: daySavingsOut,
                className: "bg-savings/12 text-savings/80", title: "Savings withdrawn",
              });

              const ariaLabel = `${monthLong} ${day}${info
                ? `, income ${fin.money(dayIncome, { decimals: 0 })}, expenses ${fin.money(dayExpenses, { decimals: 0 })}, savings in ${fin.money(daySavingsIn, { decimals: 0 })}, savings out ${fin.money(daySavingsOut, { decimals: 0 })}`
                : ", no transactions"}${recs.length > 0 ? `, ${recs.length} recurring scheduled` : ""}${bills.length > 0 ? `, ${bills.length} bills due` : ""}`;

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => selectDay(key)}
                  aria-label={ariaLabel}
                  aria-pressed={isSelected}
                  className={cn(
                    "relative flex min-h-16 min-w-0 overflow-hidden flex-col items-stretch rounded-lg border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                    "gap-0.5 px-0.5 py-1 sm:gap-1 sm:p-1.5",
                    hasData ? "border-border bg-card shadow-sm" : "border-border/40 bg-muted/10",
                    !isSelected && "hover:border-primary/40 hover:bg-primary/5",
                    isSelected && "border-primary/40 bg-primary/12 shadow-none",
                    isToday && "ring-1 ring-primary"
                  )}
                >
                  <span className={cn("text-[0.68rem] leading-none", isToday ? "font-bold text-primary" : "font-medium text-foreground/80")}>
                    {day}
                  </span>
                  {pills.length > 0 && (
                    <span className="flex flex-col gap-0.5">
                      {pills.map((p, idx) => (
                        <span
                          key={p.key}
                          title={`${p.title}: ${fin.money(p.amount)}`}
                          className={cn(
                            "finora-numeric w-full rounded-full text-center font-semibold leading-none",
                            // Mobile: no ellipsis, no horizontal padding, compact font
                            // sized to fit "+₹12.5K" at every phone width.
                            "px-0 text-[0.55rem] max-[374px]:text-[0.5rem]",
                            // Desktop: the exact original pill styling.
                            "sm:truncate sm:px-1 sm:py-0.5 sm:text-[0.58rem]",
                            p.className,
                            // Mobile caps the visible indicators at two.
                            idx >= 2 && "max-sm:hidden"
                          )}
                        >
                          <span className="sm:hidden" aria-hidden="true">
                            {p.mobileSign}{cellMoney(p.amount, fin.currency)}
                          </span>
                          <span className="hidden sm:inline">
                            {p.desktopSign}{fin.money(p.amount, { compact: true, decimals: 0 })}
                          </span>
                        </span>
                      ))}
                      {pills.length > 2 && (
                        <span
                          className="finora-numeric text-center text-[0.5rem] font-medium leading-none text-muted-foreground sm:hidden"
                          aria-hidden="true"
                          title={pills.slice(2).map((p) => `${p.title}: ${fin.money(p.amount)}`).join(", ")}
                        >
                          +{pills.length - 2} more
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

          {/* Selected-day drill-down: bottom sheet on phones, inline panel on sm+ */}
          {selected ? (
            isCompact ? (
              <DaySheet
                day={selected}
                info={selectedDayInfo}
                recurring={recurringByDate.get(selected) ?? []}
                bills={billsByDate.get(selected) ?? []}
                onClose={() => setSelected(null)}
              />
            ) : (
              <DayPanel day={selected} info={selectedDayInfo} />
            )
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

// ---------- mobile bottom sheet ----------

function DaySheet({
  day, info, recurring, bills, onClose,
}: {
  day: string;
  info?: CalendarDay;
  recurring: RecurringMarker[];
  bills: { description: string; amount: number }[];
  onClose: () => void;
}) {
  const fin = useFin();
  const [viewTx, setViewTx] = useState<Transaction | null>(null);
  const { data, isLoading } = useTransactions({ from: day, to: day, limit: 100, sortBy: "date", order: "desc" });
  // "custom" preset makes the API honor the explicit from/to window (without
  // it the server would default to the whole current month).
  const { data: savingsData } = useSavingsEntries({ preset: "custom", from: day, to: day, sortBy: "date", order: "desc", limit: 50 });
  const { data: transfersData } = useTransfers({ from: day, to: day });

  const txs = data?.transactions ?? [];
  const savingsEntries = savingsData?.entries ?? [];
  const transfers = (transfersData?.transfers ?? []).filter((t) => t.status === "COMPLETED");

  const income = txs.reduce((s, t) => (t.type === "INCOME" ? s + t.amount : s), 0);
  const expenses = txs.reduce((s, t) => (t.type === "EXPENSE" ? s + t.amount : s), 0);
  const savIn = savingsEntries.filter((e) => e.type === "DEPOSIT").reduce((s, e) => s + e.amount, 0);
  const savOut = savingsEntries.filter((e) => e.type === "WITHDRAWAL").reduce((s, e) => s + e.amount, 0);
  // Net activity = income − expenses ± savings that arrived from / left to
  // OUTSIDE the tracked accounts. Internal transfers and moves between own
  // accounts never count as income or expenses (requirement).
  const extIn = savingsEntries.filter((e) => e.type === "DEPOSIT" && e.sourceType === "EXTERNAL").reduce((s, e) => s + e.amount, 0);
  const extOut = savingsEntries.filter((e) => e.type === "WITHDRAWAL" && e.sourceType === "EXTERNAL").reduce((s, e) => s + e.amount, 0);
  const net = income - expenses + extIn - extOut;

  const count = txs.length + savingsEntries.length + transfers.length + recurring.length + bills.length
    || info?.count
    || 0;
  const nothing = !isLoading && txs.length === 0 && savingsEntries.length === 0 && transfers.length === 0 && recurring.length === 0 && bills.length === 0;

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent
        className="flex max-h-[85dvh] w-full flex-col gap-0 overflow-hidden p-0"
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-muted-foreground/40" aria-hidden="true" />
        <DialogHeader className="border-b border-border/70 px-4 pt-2 pb-3 text-left">
          <DialogTitle className="flex flex-wrap items-center gap-2 text-base">
            {fin.date(day)}
            <Badge variant="secondary" className="rounded-full bg-primary/12 text-primary border-primary/25 font-medium">
              {count} {count === 1 ? "activity" : "activities"}
            </Badge>
            {day === localTodayKey() && (
              <Badge variant="secondary" className="rounded-full bg-savings/12 text-savings border-savings/25 font-medium">Today</Badge>
            )}
          </DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Full details below — internal transfers are excluded from income &amp; expenses.
          </DialogDescription>
        </DialogHeader>

        {/* Independently scrolling body (proven modal-scroll contract). */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-4 pb-[calc(1cm+env(safe-area-inset-bottom))]">
          {/* Day summary */}
          <div className="grid grid-cols-2 gap-2" aria-label="Day summary">
            <SummaryTile label="Income" value={fin.money(income)} className="text-income" />
            <SummaryTile label="Expenses" value={fin.money(expenses)} className="text-expense" />
            <SummaryTile label="Savings added" value={fin.money(savIn)} className="text-savings" />
            <SummaryTile label="Withdrawals" value={fin.money(savOut)} className="text-savings/80" />
          </div>
          <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/8 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-[0.6rem] font-medium uppercase tracking-wider text-muted-foreground">Net activity</p>
              <p className="mt-0.5 text-[0.6rem] leading-snug text-muted-foreground/80">Transfers &amp; internal savings moves excluded</p>
            </div>
            <p className={cn("shrink-0 text-sm font-bold finora-numeric tabular-nums", net >= 0 ? "text-income" : "text-expense")}>
              {fin.money(net, { sign: true })}
            </p>
          </div>

          {/* Transactions */}
          {(isLoading || txs.length > 0) && (
            <section aria-label="Transactions">
              <SheetSectionLabel>Transactions</SheetSectionLabel>
              <div className="space-y-1.5">
                {isLoading ? (
                  Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-14 rounded-xl" />)
                ) : (
                  txs.map((t) => <SheetTxRow key={t.id} tx={t} onOpen={() => setViewTx(t)} />)
                )}
              </div>
            </section>
          )}

          {/* Savings deposits / withdrawals */}
          {savingsEntries.length > 0 && (
            <section aria-label="Savings">
              <SheetSectionLabel>Savings</SheetSectionLabel>
              <div className="space-y-1.5">
                {savingsEntries.map((e) => <SheetSavingsRow key={e.id} entry={e} />)}
              </div>
            </section>
          )}

          {/* Account transfers (internal — never income/expense) */}
          {transfers.length > 0 && (
            <section aria-label="Transfers">
              <SheetSectionLabel>Transfers</SheetSectionLabel>
              <div className="space-y-1.5">
                {transfers.map((t) => (
                  <div key={t.id} className="flex items-center gap-2.5 rounded-xl border border-primary/25 bg-primary/5 px-3 py-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary">
                      <ArrowLeftRight size={15} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.8rem] font-medium leading-tight">{t.description}</span>
                      <span className="mt-0.5 block truncate text-[0.65rem] leading-tight text-muted-foreground">
                        {t.fromName} → {t.toName} · internal, not income/expense
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-[0.85rem] font-bold leading-tight finora-numeric text-primary">{fin.money(t.amount)}</span>
                      <span className="mt-0.5 block text-[0.6rem] uppercase tracking-wide text-muted-foreground">Transfer</span>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Recurring due (scheduled, not yet recorded) */}
          {recurring.length > 0 && (
            <section aria-label="Recurring due">
              <SheetSectionLabel>Recurring due</SheetSectionLabel>
              <div className="space-y-1.5">
                {recurring.map((r, idx) => (
                  <div key={`${r.description}-${idx}`} className="flex items-center gap-2.5 rounded-xl border border-dashed border-border/80 bg-muted/10 px-3 py-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary/25 bg-primary/10 text-primary">
                      <Repeat size={15} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.8rem] font-medium leading-tight">{r.description}</span>
                      <span className="mt-0.5 block text-[0.65rem] leading-tight text-muted-foreground">
                        {r.type === "INCOME"
                          ? "Recurring income · scheduled"
                          : r.type === "TRANSFER"
                            ? "Recurring transfer · scheduled"
                            : "Recurring expense · scheduled"}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span
                        className={cn(
                          "block text-[0.85rem] font-bold leading-tight finora-numeric",
                          r.type === "INCOME" ? "text-income" : r.type === "TRANSFER" ? "text-primary" : "text-expense"
                        )}
                      >
                        {r.type === "INCOME" ? "+" : r.type === "TRANSFER" ? "" : "−"}
                        {fin.money(r.amount)}
                      </span>
                      <span className="mt-0.5 block text-[0.6rem] uppercase tracking-wide text-muted-foreground">Due</span>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Bills due (scheduled) */}
          {bills.length > 0 && (
            <section aria-label="Bills due">
              <SheetSectionLabel>Bills due</SheetSectionLabel>
              <div className="space-y-1.5">
                {bills.map((b, idx) => (
                  <div key={`${b.description}-${idx}`} className="flex items-center gap-2.5 rounded-xl border border-dashed border-savings/30 bg-savings/5 px-3 py-2.5">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-savings/25 bg-savings/10 text-savings">
                      <Receipt size={15} aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.8rem] font-medium leading-tight">{b.description}</span>
                      <span className="mt-0.5 block text-[0.65rem] leading-tight text-muted-foreground">Bill payment · scheduled</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-[0.85rem] font-bold leading-tight finora-numeric text-savings">{fin.money(b.amount)}</span>
                      <span className="mt-0.5 block text-[0.6rem] uppercase tracking-wide text-muted-foreground">Due</span>
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {nothing && (
            <div className="rounded-xl border border-dashed border-border/80 bg-muted/20 px-4 py-6 text-center text-sm text-muted-foreground">
              No recorded activity on this day.
            </div>
          )}
        </div>

        <TransactionDetailsDialog transaction={viewTx} open={!!viewTx} onOpenChange={(o) => !o && setViewTx(null)} />
      </DialogContent>
    </Dialog>
  );
}

function SummaryTile({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className="rounded-xl border border-border/70 bg-muted/20 px-3 py-2">
      <p className="text-[0.6rem] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn("mt-1 truncate text-sm font-bold leading-tight finora-numeric", className)} title={value}>{value}</p>
    </div>
  );
}

function SheetSectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <p className="mb-2 text-[0.65rem] font-semibold uppercase tracking-wider text-muted-foreground">{children}</p>
  );
}

/** One recorded transaction — tap to open the full details dialog. */
function SheetTxRow({ tx, onOpen }: { tx: Transaction; onOpen: () => void }) {
  const fin = useFin();
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-2.5 rounded-xl border border-border/70 bg-card/60 px-3 py-2.5 text-left transition-colors active:bg-primary/8"
    >
      <span
        className={cn(
          "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
          tx.type === "INCOME" ? "border-income/20 bg-income/10 text-income" : "border-expense/20 bg-expense/10 text-expense"
        )}
      >
        <CategoryIcon category={tx.category} size={15} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.8rem] font-medium leading-tight">{tx.description}</span>
        <span className="mt-0.5 block truncate text-[0.65rem] leading-tight text-muted-foreground">
          {tx.category.name}{tx.accountName ? ` · ${tx.accountName}` : ""}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className={cn("block text-[0.85rem] font-bold leading-tight finora-numeric", tx.type === "INCOME" ? "text-income" : "text-expense")}>
          {tx.type === "INCOME" ? "+" : "−"}{fin.money(tx.amount)}
        </span>
        <span className="mt-0.5 block text-[0.6rem] uppercase tracking-wide text-muted-foreground">
          {tx.type === "INCOME" ? "Income" : "Expense"}
        </span>
      </span>
    </button>
  );
}

/** One savings deposit/withdrawal with its account and source. */
function SheetSavingsRow({ entry }: { entry: SavingsEntry }) {
  const fin = useFin();
  const deposit = entry.type === "DEPOSIT";
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-savings/25 bg-savings/5 px-3 py-2.5">
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-savings/25 bg-savings/10 text-savings">
        <PiggyBank size={15} aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.8rem] font-medium leading-tight">{entry.description}</span>
        <span className="mt-0.5 block truncate text-[0.65rem] leading-tight text-muted-foreground">
          {deposit ? "Added to" : "Withdrawn from"} {entry.account.name} · {entry.account.bankName} ·{" "}
          {entry.sourceType === "EXTERNAL" ? "external source" : "internal move"}
        </span>
      </span>
      <span className="shrink-0 text-right">
        <span className={cn("block text-[0.85rem] font-bold leading-tight finora-numeric", deposit ? "text-savings" : "text-savings/80")}>
          {deposit ? "+" : "−"}{fin.money(entry.amount)}
        </span>
        <span className="mt-0.5 block text-[0.6rem] uppercase tracking-wide text-muted-foreground">
          {deposit ? "Savings in" : "Withdrawal"}
        </span>
      </span>
    </div>
  );
}

// ---------- selected-day panel (desktop sm+, unchanged) ----------

function DayPanel({ day, info }: { day: string; info?: CalendarDay }) {
  const fin = useFin();
  const [viewTx, setViewTx] = useState<Transaction | null>(null);
  const { data, isLoading } = useTransactions({ from: day, to: day, limit: 100, sortBy: "date", order: "desc" });
  // "custom" preset makes the API honor the explicit from/to window (without
  // it the server would default to the whole current month).
  const { data: savingsData } = useSavingsEntries({ preset: "custom", from: day, to: day, sortBy: "date", order: "desc", limit: 50 });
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
          <span className="text-xs font-medium finora-numeric text-income">+{fin.money(info.income)}</span>
        )}
        {info && info.expenses > 0 && (
          <span className="text-xs font-medium finora-numeric text-expense">−{fin.money(info.expenses)}</span>
        )}
        {info && (info.savingsIn ?? 0) > 0 && (
          <span className="text-xs font-medium finora-numeric text-savings">↑{fin.money(info.savingsIn)} saved</span>
        )}
        {info && (info.savingsOut ?? 0) > 0 && (
          <span className="text-xs font-medium finora-numeric text-savings/80">↓{fin.money(info.savingsOut)} withdrawn</span>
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
              <span className={cn("shrink-0 font-semibold finora-numeric", e.type === "DEPOSIT" ? "text-income" : "text-expense")}>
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
              <span className="shrink-0 font-semibold finora-numeric text-primary">{fin.money(t.amount)}</span>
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
