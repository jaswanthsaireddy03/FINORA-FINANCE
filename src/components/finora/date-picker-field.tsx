"use client";

// Touch-friendly, Vaul-safe calendar date picker using react-day-picker.
// Replaces native <input type="date"> in transaction filters so mobile browsers,
// Android WebView, and Vaul drawers never swallow or block date selection.

import { useState } from "react";
import { DayPicker } from "react-day-picker";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from "lucide-react";
import { localTodayKey, pad } from "@/lib/format";
import { useFin } from "@/components/finora/shared";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function toLocalDate(key: string): Date | undefined {
  if (!DATE_KEY_RE.test(key)) return undefined;
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function fromLocalDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function LedgerCalendar({
  value,
  onSelect,
  onClose,
}: {
  value: string;
  onSelect: (next: string) => void;
  onClose?: () => void;
}) {
  const selected = toLocalDate(value);
  const [month, setMonth] = useState<Date>(() => selected ?? new Date());
  const currentYear = new Date().getFullYear();

  return (
    <div data-vaul-no-drag="" className="select-none">
      <DayPicker
        mode="single"
        selected={selected}
        month={month}
        onMonthChange={setMonth}
        captionLayout="dropdown"
        startMonth={new Date(currentYear - 15, 0)}
        endMonth={new Date(currentYear + 2, 11)}
        onSelect={(day) => {
          if (day) {
            onSelect(fromLocalDate(day));
            onClose?.();
          }
        }}
        showOutsideDays
        components={{
          Chevron: ({ orientation }) =>
            orientation === "left" ? (
              <ChevronLeft className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            ),
        }}
        classNames={{
          root: "w-full p-2.5",
          months: "relative flex flex-col",
          month: "space-y-2.5",
          month_caption: "relative flex h-8 items-center justify-center px-8",
          dropdowns: "flex items-center gap-1.5 text-xs font-semibold",
          dropdown_root: "relative inline-flex items-center rounded-md border border-border/70 bg-background px-1.5 py-1",
          dropdown: "bg-background text-foreground text-xs font-semibold outline-none cursor-pointer",
          months_dropdown: "pr-1",
          years_dropdown: "pr-1",
          caption_label: "hidden",
          nav: "pointer-events-none absolute inset-x-0 top-0 flex h-8 items-center justify-between",
          button_previous:
            "pointer-events-auto inline-flex h-7 w-7 items-center justify-center rounded-md border border-border/70 bg-background text-foreground hover:bg-muted transition-colors",
          button_next:
            "pointer-events-auto inline-flex h-7 w-7 items-center justify-center rounded-md border border-border/70 bg-background text-foreground hover:bg-muted transition-colors",
          month_grid: "w-full border-collapse",
          weekdays: "grid grid-cols-7 mb-1",
          weekday: "text-center text-[0.68rem] font-medium text-muted-foreground py-1",
          weeks: "space-y-1",
          week: "grid grid-cols-7",
          day: "flex items-center justify-center p-0.5 text-center",
          day_button:
            "inline-flex h-8 w-8 items-center justify-center rounded-lg text-xs font-medium transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
          today: "[&>button]:border [&>button]:border-primary/50 [&>button]:text-primary [&>button]:font-semibold",
          selected:
            "[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:hover:bg-primary [&>button]:hover:text-primary-foreground [&>button]:font-semibold",
          outside: "[&>button]:text-muted-foreground/45",
          disabled: "[&>button]:opacity-35 [&>button]:pointer-events-none",
        }}
      />
      <div className="flex items-center justify-between gap-2 border-t border-border/60 px-3 py-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2.5 text-xs"
          onClick={() => {
            const today = localTodayKey();
            onSelect(today);
            setMonth(new Date());
            onClose?.();
          }}
        >
          Today
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2.5 text-xs text-muted-foreground"
          onClick={() => {
            onSelect("");
            onClose?.();
          }}
        >
          Clear
        </Button>
      </div>
    </div>
  );
}

interface DatePickerFieldProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  /** Controlled inline mode (used inside mobile Drawers to avoid portal focus/tap conflicts). */
  inlineMode?: {
    isOpen: boolean;
    onToggle: () => void;
  };
}

export function DatePickerField({
  id,
  value,
  onChange,
  placeholder = "Select date",
  ariaLabel,
  className,
  inlineMode,
}: DatePickerFieldProps) {
  const fin = useFin();
  const [popoverOpen, setPopoverOpen] = useState(false);
  const formatted = DATE_KEY_RE.test(value) ? fin.date(`${value}T00:00:00.000Z`) : "";
  const isOpen = inlineMode ? inlineMode.isOpen : popoverOpen;

  const buttonContent = (
    <>
      <CalendarIcon size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className={cn("truncate finora-numeric", formatted ? "text-foreground" : "text-muted-foreground")}>
        {formatted || placeholder}
      </span>
    </>
  );

  const clearBtn = formatted ? (
    <button
      type="button"
      aria-label={`Clear ${ariaLabel ?? "date"}`}
      onClick={() => onChange("")}
      className="mr-1.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      <X size={13} />
    </button>
  ) : null;

  const wrapperClass = cn(
    "border-input dark:bg-input/30 flex h-10 w-full min-w-0 items-center rounded-md border bg-transparent shadow-xs transition-[color,box-shadow]",
    isOpen && "border-ring ring-ring/50 ring-[3px]",
    className
  );

  if (inlineMode) {
    return (
      <div data-vaul-no-drag="" className={wrapperClass}>
        <button
          id={id}
          type="button"
          aria-label={ariaLabel ?? placeholder}
          aria-expanded={isOpen}
          onClick={inlineMode.onToggle}
          className="flex h-full min-w-0 flex-1 items-center gap-2 px-3 text-left text-sm outline-none"
        >
          {buttonContent}
        </button>
        {clearBtn}
      </div>
    );
  }

  return (
    <div className={wrapperClass}>
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger asChild>
          <button
            id={id}
            type="button"
            aria-label={ariaLabel ?? placeholder}
            className="flex h-full min-w-0 flex-1 items-center gap-2 px-3 text-left text-sm outline-none"
          >
            {buttonContent}
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-[290px] p-0" align="start" collisionPadding={12}>
          <LedgerCalendar
            value={value}
            onSelect={onChange}
            onClose={() => setPopoverOpen(false)}
          />
        </PopoverContent>
      </Popover>
      {clearBtn}
    </div>
  );
}
