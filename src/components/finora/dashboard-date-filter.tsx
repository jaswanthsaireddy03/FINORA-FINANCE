"use client";

// Dashboard date filter — the month scoping control for the dashboard view.
// It replaces the former PWA "Install App" topbar button. Every month-scoped
// dashboard widget (summary cards, budget tracker, recent transactions and
// the financial calendar) follows the month selected here.
//
//   [◀] [ December 2026 ▾ ] [▶]   (+ a "This Month" reset while filtered)
//
// The ▾ trigger opens a popover with a year-navigable 12-month grid and quick
// jumps (This Month / Last Month). Future months are disabled — the dashboard
// only reports recorded activity.

import { useState } from "react";
import { addMonths, formatMonth, localMonthKey, pad } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { CalendarRange, ChevronDown, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

interface DashboardDateFilterProps {
  /** Selected dashboard month, "YYYY-MM". */
  month: string;
  /** Called with the new "YYYY-MM" whenever the user changes the period. */
  onChange: (month: string) => void;
}

export function DashboardDateFilter({ month, onChange }: DashboardDateFilterProps) {
  const currentMonth = localMonthKey();
  const isCurrent = month === currentMonth;
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(() => Number(month.slice(0, 4)));

  const selectedYear = Number(month.slice(0, 4));
  // Snap the picker grid to the selected year each time the popover opens.
  const handleOpenChange = (next: boolean) => {
    if (next) setYear(selectedYear);
    setOpen(next);
  };

  const pick = (key: string) => {
    onChange(key);
    setOpen(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5 max-sm:w-full sm:gap-2">
      <Button
        variant="outline"
        size="icon"
        className="h-8 w-8 sm:h-9 sm:w-9"
        onClick={() => onChange(addMonths(month, -1))}
        aria-label="Previous month"
        title="Previous month"
      >
        <ChevronLeft size={15} />
      </Button>

      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Dashboard period ${formatMonth(month, true)}. Select a different month.`}
            className={cn(
              "inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-3 text-sm font-semibold transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 max-sm:flex-1 max-sm:justify-center sm:h-9",
              open && "bg-muted"
            )}
          >
            <CalendarRange size={14} className="text-primary" aria-hidden="true" />
            <span>{formatMonth(month, true)}</span>
            <ChevronDown size={13} className="text-muted-foreground" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-64 p-0" align="end">
          {/* Year navigation */}
          <div className="flex items-center justify-between border-b border-border px-3 py-2">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => setYear((y) => y - 1)}
              aria-label="Previous year"
            >
              <ChevronLeft size={14} />
            </Button>
            <p className="text-sm font-semibold tabular-nums">{year}</p>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={() => setYear((y) => y + 1)}
              disabled={year >= Number(currentMonth.slice(0, 4))}
              aria-label="Next year"
            >
              <ChevronRight size={14} />
            </Button>
          </div>

          {/* Month grid — future months disabled (nothing to report yet) */}
          <div className="grid grid-cols-4 gap-1 p-2.5" role="group" aria-label={`Months in ${year}`}>
            {MONTHS_SHORT.map((label, i) => {
              const key = `${year}-${pad(i + 1)}`;
              const disabled = key > currentMonth; // YYYY-MM compares correctly
              const selected = key === month;
              const now = key === currentMonth;
              return (
                <button
                  key={key}
                  type="button"
                  disabled={disabled}
                  onClick={() => pick(key)}
                  aria-pressed={selected}
                  className={cn(
                    "rounded-lg border px-1 py-1.5 text-xs font-medium transition-colors",
                    selected
                      ? "border-primary/50 bg-primary/15 text-primary"
                      : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground",
                    !selected && now && "border-border",
                    disabled && "cursor-not-allowed opacity-35 hover:bg-transparent hover:text-muted-foreground"
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Quick jumps */}
          <div className="flex gap-2 border-t border-border p-2.5">
            <Button size="sm" variant="outline" className="h-8 flex-1" onClick={() => pick(currentMonth)}>
              This Month
            </Button>
            <Button size="sm" variant="outline" className="h-8 flex-1" onClick={() => pick(addMonths(currentMonth, -1))}>
              Last Month
            </Button>
          </div>
        </PopoverContent>
      </Popover>

      <Button
        variant="outline"
        size="icon"
        className="h-8 w-8 sm:h-9 sm:w-9"
        onClick={() => onChange(addMonths(month, 1))}
        disabled={month >= currentMonth}
        aria-label="Next month"
        title="Next month"
      >
        <ChevronRight size={15} />
      </Button>

      {!isCurrent && (
        <Button
          variant="ghost"
          size="sm"
          className="h-8 px-2.5 sm:h-9"
          onClick={() => onChange(currentMonth)}
          aria-label="Reset to current month"
          title="Reset to current month"
        >
          <RotateCcw size={14} className="mr-1.5" />
          <span className="hidden min-[420px]:inline">This Month</span>
        </Button>
      )}
    </div>
  );
}
