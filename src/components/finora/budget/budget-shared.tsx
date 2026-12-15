"use client";

// Shared helpers, status tokens, and money input for the Monthly Budget module.
import type { Ref } from "react";
import { Input } from "@/components/ui/input";
import { useFin } from "@/components/finora/shared";
import { getCurrencySymbol } from "@/lib/format";
import type { BudgetResponse, CategoryBudgetInfo } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CheckCircle2, OctagonAlert, TriangleAlert } from "lucide-react";

export type BudgetStatus = BudgetResponse["status"];
export type CategoryStatus = CategoryBudgetInfo["status"];

export const STATUS_LABEL: Record<BudgetStatus, string> = {
  none: "No Budget",
  ok: "On Track",
  warning: "Warning",
  critical: "Budget Reached",
  exceeded: "Over Budget",
};

export const STATUS_TEXT: Record<BudgetStatus, string> = {
  none: "text-muted-foreground",
  ok: "text-income",
  warning: "text-savings",
  critical: "text-expense",
  exceeded: "text-expense",
};

export const STATUS_CHIP: Record<BudgetStatus, string> = {
  none: "bg-muted text-muted-foreground border-border",
  ok: "bg-income/12 text-income border-income/25",
  warning: "bg-savings/12 text-savings border-savings/25",
  critical: "bg-expense/12 text-expense border-expense/25",
  exceeded: "bg-expense/12 text-expense border-expense/25",
};

export const BAR_CLASS: Record<BudgetStatus, string> = {
  none: "bg-muted [&>[data-slot=progress-indicator]]:bg-primary",
  ok: "bg-muted [&>[data-slot=progress-indicator]]:bg-income",
  warning: "bg-muted [&>[data-slot=progress-indicator]]:bg-savings",
  critical: "bg-muted [&>[data-slot=progress-indicator]]:bg-expense",
  exceeded: "bg-muted [&>[data-slot=progress-indicator]]:bg-expense",
};

export function StatusIconOf({ status, size = 14 }: { status: BudgetStatus; size?: number }) {
  if (status === "ok") return <CheckCircle2 size={size} aria-hidden="true" />;
  if (status === "exceeded" || status === "critical") return <OctagonAlert size={size} aria-hidden="true" />;
  return <TriangleAlert size={size} aria-hidden="true" />;
}

export function formatPct(value: number): string {
  if (!Number.isFinite(value)) return "0%";
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}

export function MoneyInput({
  id,
  value,
  onChange,
  onBlur,
  ariaLabel,
  placeholder,
  wrapperClassName,
  inputClassName,
  inputRef,
  invalid,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  ariaLabel: string;
  placeholder?: string;
  wrapperClassName?: string;
  inputClassName?: string;
  inputRef?: Ref<HTMLInputElement>;
  invalid?: boolean;
}) {
  const fin = useFin();
  return (
    <div className={cn("relative", wrapperClassName)}>
      <span
        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground finora-numeric"
        aria-hidden="true"
      >
        {getCurrencySymbol(fin.currency)}
      </span>
      <Input
        id={id}
        ref={inputRef}
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder ?? "0.00"}
        aria-label={ariaLabel}
        aria-invalid={invalid || undefined}
        className={cn("pl-7 finora-numeric", inputClassName)}
      />
    </div>
  );
}
