"use client";

import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useBudget, useBudgetHistory, useCategories, useSaveBudget } from "@/lib/hooks";
import { useFinoraStore } from "@/lib/store";
import {
  addMonths,
  clamp,
  formatMonth,
  getCurrencySymbol,
  localMonthKey,
  monthLabel,
  round2,
} from "@/lib/format";
import {
  CategoryBadge,
  ConfirmDialog,
  EmptyState,
  SectionCard,
  useFin,
} from "@/components/finora/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { BudgetResponse } from "@/lib/types";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  History,
  LayoutGrid,
  Loader2,
  OctagonAlert,
  Pencil,
  PiggyBank,
  Plus,
  Save,
  Settings2,
  Target,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  Trash2,
  Undo2,
} from "lucide-react";

// ---------- local types ----------

type BudgetStatus = BudgetResponse["status"]; // "none" | "ok" | "warning" | "critical" | "exceeded"
type CategoryStatus = Exclude<BudgetStatus, "none">;

interface DraftRow {
  categoryId: string;
  limit: string;
}

/** User edits for the active month, pinned to the server payload they started from. */
interface BudgetDraft {
  signature: string;
  month: string;
  limit: string;
  rows: DraftRow[];
}

interface CategoryRowModel {
  categoryId: string;
  name: string;
  color: string | null;
  spent: number;
  remaining: number;
  utilization: number;
  status: CategoryStatus;
  limit: string;
  unsaved: boolean;
}

interface RemoveTarget {
  categoryId: string;
  name: string;
}

// ---------- status styling (ok=income · warning=savings · critical/exceeded=expense) ----------

const STATUS_TEXT: Record<BudgetStatus, string> = {
  none: "text-muted-foreground",
  ok: "text-income",
  warning: "text-savings",
  critical: "text-expense",
  exceeded: "text-expense",
};

const STATUS_CHIP: Record<BudgetStatus, string> = {
  none: "bg-muted text-muted-foreground border-border",
  ok: "bg-income/12 text-income border-income/25",
  warning: "bg-savings/12 text-savings border-savings/25",
  critical: "bg-expense/12 text-expense border-expense/25",
  exceeded: "bg-expense/12 text-expense border-expense/25",
};

const MAIN_BAR: Record<BudgetStatus, string> = {
  none: "h-3.5 bg-muted [&>[data-slot=progress-indicator]]:bg-primary",
  ok: "h-3.5 bg-muted [&>[data-slot=progress-indicator]]:bg-primary",
  warning: "h-3.5 bg-muted [&>[data-slot=progress-indicator]]:bg-savings",
  critical: "h-3.5 bg-muted [&>[data-slot=progress-indicator]]:bg-expense",
  exceeded: "h-3.5 bg-muted [&>[data-slot=progress-indicator]]:bg-expense",
};

const THIN_BAR: Record<BudgetStatus, string> = {
  none: "h-1.5 bg-muted [&>[data-slot=progress-indicator]]:bg-primary",
  ok: "h-1.5 bg-muted [&>[data-slot=progress-indicator]]:bg-primary",
  warning: "h-1.5 bg-muted [&>[data-slot=progress-indicator]]:bg-savings",
  critical: "h-1.5 bg-muted [&>[data-slot=progress-indicator]]:bg-expense",
  exceeded: "h-1.5 bg-muted [&>[data-slot=progress-indicator]]:bg-expense",
};

const CATEGORY_CHIP_LABEL: Record<CategoryStatus, string> = {
  ok: "On track",
  warning: "Warning",
  critical: "At limit",
  exceeded: "Over",
};

// ---------- helpers ----------

function computeCategoryStatus(utilization: number): CategoryStatus {
  if (utilization > 100) return "exceeded";
  if (utilization >= 100) return "critical";
  if (utilization >= 80) return "warning";
  return "ok";
}

function historyUtilClass(utilization: number): string {
  if (utilization >= 100) return "bg-expense/12 text-expense border-expense/25";
  if (utilization >= 80) return "bg-savings/12 text-savings border-savings/25";
  return "bg-income/12 text-income border-income/25";
}

/** Content signature of a budget payload — used to detect real server changes. */
function budgetSignature(month: string, b: BudgetResponse): string {
  return `${month}|${b.hasBudget ? b.limit : "none"}|${b.categoryBudgets
    .map((cb) => `${cb.categoryId}=${cb.limit}`)
    .join(",")}`;
}

// ---------- small shared pieces ----------

interface MoneyInputProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  ariaLabel: string;
  placeholder?: string;
  wrapperClassName?: string;
  inputClassName?: string;
  inputRef?: React.Ref<HTMLInputElement>;
  invalid?: boolean;
}

function MoneyInput({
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
}: MoneyInputProps) {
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

const SERIES_COLORS: Record<string, string> = { Budget: "#22d3ee", Spent: "#fb7185" };

interface ChartTipPayloadItem {
  name?: string;
  value?: number | string;
  fill?: string;
}

function BudgetChartTip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: ChartTipPayloadItem[];
  label?: string;
}) {
  const fin = useFin();
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-border bg-popover/95 px-3 py-2 shadow-xl">
      {label && <p className="text-xs font-semibold">{label}</p>}
      <div className="mt-1.5 space-y-1">
        {payload.map((item) => (
          <div key={item.name ?? "series"} className="flex items-center gap-2 text-xs">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: item.fill ?? SERIES_COLORS[item.name ?? ""] ?? "#22d3ee" }}
              aria-hidden="true"
            />
            <span className="text-muted-foreground">{item.name}</span>
            <span className="ml-auto font-semibold finora-numeric">{fin.money(Number(item.value ?? 0))}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- main view ----------

export function BudgetView() {
  const [month, setMonth] = useState(() => localMonthKey());
  const [draft, setDraft] = useState<BudgetDraft | null>(null);
  const [limitTouched, setLimitTouched] = useState(false);
  const [newCategoryId, setNewCategoryId] = useState("");
  const [newCategoryLimit, setNewCategoryLimit] = useState("");
  const [removeTarget, setRemoveTarget] = useState<RemoveTarget | null>(null);

  const currentMonth = useMemo(() => localMonthKey(), []);
  const prevMonth = useMemo(() => addMonths(month, -1), [month]);

  const fin = useFin();
  const openTxModal = useFinoraStore((s) => s.openTxModal);

  const { data: budget, isLoading } = useBudget(month);
  const { data: prevBudget } = useBudget(prevMonth);
  const { data: history, isLoading: historyLoading } = useBudgetHistory();
  const { data: categories, isLoading: categoriesLoading } = useCategories("EXPENSE");
  const saveBudget = useSaveBudget();

  const limitInputRef = useRef<HTMLInputElement>(null);
  const configRef = useRef<HTMLDivElement>(null);

  // Drafts live alongside the server payload they were derived from: when the
  // budget data for the active month changes on the server (a real change — e.g.
  // after saving, or a month switch) the drafts fall back to server values, while
  // unrelated refetches with identical content keep them intact.
  const serverSignature = useMemo(
    () => (budget ? budgetSignature(month, budget) : null),
    [budget, month]
  );
  const fallbackRows = useMemo(
    () => (budget?.categoryBudgets ?? []).map((cb) => ({ categoryId: cb.categoryId, limit: String(cb.limit) })),
    [budget]
  );
  const draftActive = draft != null && draft.signature === serverSignature && draft.month === month;
  const limitDraft = draftActive ? draft.limit : budget?.hasBudget ? String(budget.limit) : "";
  const rows = draftActive ? draft.rows : fallbackRows;

  const commitDraft = (next: { limit?: string; rows?: DraftRow[] }) => {
    if (!serverSignature) return;
    setDraft({
      signature: serverSignature,
      month,
      limit: next.limit ?? limitDraft,
      rows: next.rows ?? rows,
    });
  };

  const changeMonth = (next: string) => {
    setMonth(next);
    setLimitTouched(false);
    setDraft(null);
  };

  // ---------- derived state / validation ----------

  const limitValue = Number(limitDraft);
  const limitValid = limitDraft.trim() !== "" && Number.isFinite(limitValue) && limitValue > 0;

  // The API replaces ALL category budgets when the list is provided, so the save
  // payload always carries the complete desired list (rows with limit > 0).
  const savedRows = useMemo(
    () =>
      rows
        .map((row) => ({ categoryId: row.categoryId, value: Number(row.limit) }))
        .filter((row) => Number.isFinite(row.value) && row.value > 0)
        .map((row) => ({ categoryId: row.categoryId, limit: round2(row.value) })),
    [rows]
  );
  const rowsTotal = useMemo(() => savedRows.reduce((sum, row) => sum + row.limit, 0), [savedRows]);
  const overLimit = limitValid && rowsTotal > limitValue + 1e-9;
  const limitError = limitTouched && !limitValid;
  const saveDisabled = overLimit || saveBudget.isPending;

  const dirty = useMemo(() => {
    if (!budget) return false;
    const serverLimit = budget.hasBudget ? String(budget.limit) : "";
    if (limitDraft.trim() !== serverLimit) return true;
    if (savedRows.length !== rows.length) return true; // a row was blanked out (dropped on save)
    const serverRows = budget.categoryBudgets.map((cb) => `${cb.categoryId}=${cb.limit}`).sort().join(",");
    const localRows = savedRows.map((row) => `${row.categoryId}=${row.limit}`).sort().join(",");
    return serverRows !== localRows;
  }, [budget, limitDraft, rows.length, savedRows]);

  const categoryById = useMemo(() => new Map((categories ?? []).map((c) => [c.id, c])), [categories]);
  const serverCategoryBudgets = useMemo(
    () => new Map((budget?.categoryBudgets ?? []).map((cb) => [cb.categoryId, cb])),
    [budget]
  );

  const rowModels = useMemo<CategoryRowModel[]>(() => {
    return rows.flatMap((row) => {
      const server = serverCategoryBudgets.get(row.categoryId);
      const category = categoryById.get(row.categoryId);
      const name = server?.name ?? category?.name;
      if (!name) return []; // unknown/deleted category — hidden until it disappears on save
      const value = Number(row.limit);
      const limit = Number.isFinite(value) && value > 0 ? value : 0;
      const spent = server?.spent ?? 0;
      const utilization = limit > 0 ? (spent / limit) * 100 : 0;
      const unchanged = server != null && server.limit === value;
      return [
        {
          categoryId: row.categoryId,
          name,
          color: server?.color ?? category?.color ?? null,
          spent,
          remaining: limit - spent,
          utilization,
          status: unchanged && server ? server.status : computeCategoryStatus(utilization),
          limit: row.limit,
          unsaved: !unchanged,
        },
      ];
    });
  }, [rows, serverCategoryBudgets, categoryById]);

  const addableCategories = useMemo(() => {
    const configured = new Set(rows.map((row) => row.categoryId));
    return (categories ?? []).filter((c) => !configured.has(c.id));
  }, [categories, rows]);

  const historySortedDesc = useMemo(
    () => [...(history ?? [])].sort((a, b) => b.month.localeCompare(a.month)),
    [history]
  );
  const chartData = useMemo(() => {
    if (!history || history.length === 0) return [];
    return [...history]
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-12)
      .map((item) => ({ label: monthLabel(item.month), limit: item.limit, spent: item.spent }));
  }, [history]);

  const trendNote = useMemo(() => {
    if (!history) return null;
    const prevKey = addMonths(currentMonth, -1);
    const current = history.find((item) => item.month === currentMonth);
    const previous = history.find((item) => item.month === prevKey);
    if (!current || !previous) return null;
    return { current, previous, delta: current.utilization - previous.utilization, prevKey };
  }, [history, currentMonth]);

  // ---------- handlers ----------

  const scrollToConfig = (focusLimit: boolean) => {
    configRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (focusLimit) window.setTimeout(() => limitInputRef.current?.focus(), 400);
  };

  const handleCopyPrevious = () => {
    if (!prevBudget?.hasBudget) return;
    commitDraft({
      limit: String(prevBudget.limit),
      rows: prevBudget.categoryBudgets.map((cb) => ({
        categoryId: cb.categoryId,
        limit: String(cb.limit),
      })),
    });
    toast.success(`Copied ${formatMonth(prevMonth)} configuration — review and save.`);
    limitInputRef.current?.focus();
  };

  const handleAddRow = () => {
    const value = Number(newCategoryLimit);
    if (!newCategoryId || !Number.isFinite(value) || value <= 0) {
      toast.error("Pick a category and enter a limit greater than 0.");
      return;
    }
    commitDraft({ rows: [...rows, { categoryId: newCategoryId, limit: newCategoryLimit }] });
    setNewCategoryId("");
    setNewCategoryLimit("");
  };

  const handleRemoveRow = () => {
    if (!removeTarget) return;
    const target = removeTarget;
    commitDraft({ rows: rows.filter((row) => row.categoryId !== target.categoryId) });
    setRemoveTarget(null);
    toast.success(`Removed ${target.name} budget — save to apply.`);
  };

  const handleSave = async () => {
    if (!limitValid) {
      setLimitTouched(true);
      limitInputRef.current?.focus();
      toast.error("Enter a monthly budget limit greater than 0.");
      return;
    }
    if (overLimit) return;
    try {
      await saveBudget.mutateAsync({
        month,
        limit: round2(limitValue),
        categoryBudgets: savedRows,
      });
      toast.success(`Budget for ${formatMonth(month)} saved.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save budget.");
    }
  };

  // ---------- render ----------

  const monthSubline = isLoading
    ? "Loading…"
    : budget?.hasBudget
      ? `${budget.utilization.toFixed(0)}% of limit used`
      : budget
        ? "No budget set"
        : "—";

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* ---- Month navigation ---- */}
      <nav aria-label="Budget month" className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9 shrink-0"
            onClick={() => changeMonth(addMonths(month, -1))}
            aria-label="Previous month"
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </Button>
          <div className="min-w-[7.5rem] px-1 text-center md:min-w-[10.5rem]" aria-live="polite">
            <p className="text-sm font-semibold leading-tight">{formatMonth(month, true)}</p>
            <p className="text-[0.68rem] text-muted-foreground">{monthSubline}</p>
          </div>
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9 shrink-0"
            onClick={() => changeMonth(addMonths(month, 1))}
            aria-label="Next month"
          >
            <ChevronRight size={16} aria-hidden="true" />
          </Button>
          {month !== currentMonth && (
            <Button variant="ghost" size="sm" className="ml-1" onClick={() => changeMonth(currentMonth)}>
              <Undo2 size={14} className="mr-1.5" /> Current Month
            </Button>
          )}
        </div>
        <p className="hidden max-w-xs text-right text-xs leading-relaxed text-muted-foreground md:block">
          Budgets are configured per month — a new month starts fresh until you set its limit.
        </p>
      </nav>

      {/* ---- Budget status ---- */}
      <SectionCard
        icon={PiggyBank}
        title="Budget Status"
        description={isLoading ? month : `${formatMonth(month)} · budget vs actual spending`}
        actions={
          budget?.hasBudget ? (
            <>
              <Button
                size="sm"
                variant="ghost"
                className="hidden sm:inline-flex"
                onClick={() => openTxModal({ defaultType: "EXPENSE" })}
              >
                <Plus size={14} className="mr-1.5" /> Add Expense
              </Button>
              <Button size="sm" variant="outline" onClick={() => scrollToConfig(true)}>
                <Pencil size={14} className="mr-1.5" /> Edit Budget
              </Button>
            </>
          ) : undefined
        }
      >
        {isLoading ? (
          <div className="h-44 animate-pulse rounded-xl bg-muted/40" />
        ) : budget && budget.hasBudget ? (
          <BudgetStatusBody budget={budget} />
        ) : (
          <EmptyState
            icon={Target}
            title={`No budget set for ${formatMonth(month)}`}
            description={
              budget && budget.spent > 0
                ? `You've already spent ${fin.money(budget.spent)} this month. Configure a limit below to unlock utilization tracking, alerts and category budgets.`
                : "Budget utilization, threshold alerts and category budgets all need a configured monthly limit. Set one below to get started."
            }
            action={
              <Button size="sm" className="font-medium" onClick={() => scrollToConfig(true)}>
                <Target size={14} className="mr-1.5" /> Configure Budget
              </Button>
            }
          />
        )}
      </SectionCard>

      {/* ---- Configuration + category budgets ---- */}
      <div className="grid grid-cols-1 items-start gap-3 sm:gap-4 lg:grid-cols-5">
        <div ref={configRef} className="min-w-0 scroll-mt-24 lg:col-span-2">
          <SectionCard
            icon={Settings2}
            title="Monthly Budget Configuration"
            description={`Limit and category allocation for ${formatMonth(month)}`}
          >
            {isLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-3 w-full max-w-sm" />
                <Skeleton className="h-9 w-36" />
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <Label htmlFor="budget-limit">Monthly budget limit</Label>
                  <div className="mt-1.5">
                    <MoneyInput
                      id="budget-limit"
                      inputRef={limitInputRef}
                      value={limitDraft}
                      onChange={(v) => commitDraft({ limit: v })}
                      onBlur={() => setLimitTouched(true)}
                      ariaLabel="Monthly budget limit"
                      inputClassName="h-10 text-base"
                      invalid={limitError}
                    />
                  </div>
                  {limitError && (
                    <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-expense">
                      <TriangleAlert size={12} aria-hidden="true" /> Enter a monthly limit greater than 0.
                    </p>
                  )}
                  <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                    The monthly limit for {formatMonth(month, true)}. Spent is calculated from your expense
                    transactions only.
                  </p>
                </div>

                {prevBudget?.hasBudget && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="w-full sm:w-auto"
                    onClick={handleCopyPrevious}
                  >
                    <Copy size={14} className="mr-1.5" /> Copy from {formatMonth(prevMonth)}
                  </Button>
                )}

                <Separator />

                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <Button onClick={() => void handleSave()} disabled={saveDisabled}>
                      {saveBudget.isPending ? (
                        <Loader2 size={14} className="mr-1.5 animate-spin" />
                      ) : (
                        <Save size={14} className="mr-1.5" />
                      )}
                      {saveBudget.isPending ? "Saving…" : "Save Budget"}
                    </Button>
                    {dirty && !saveBudget.isPending && (
                      <Badge
                        variant="secondary"
                        className="rounded-full border-primary/25 bg-primary/12 font-medium text-primary"
                      >
                        Unsaved changes
                      </Badge>
                    )}
                  </div>
                  {overLimit && (
                    <p className="flex items-start gap-1.5 text-xs font-medium text-expense">
                      <TriangleAlert size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                      Category budgets total {fin.money(rowsTotal)}, above the {fin.money(limitValue)} monthly
                      limit. Lower a category limit or raise the monthly limit.
                    </p>
                  )}
                  <p className="text-[0.7rem] leading-relaxed text-muted-foreground">
                    Saving replaces this month&apos;s category budgets with the list next to this card — rows with
                    a limit of 0 are dropped.
                  </p>
                </div>
              </div>
            )}
          </SectionCard>
        </div>

        <div className="lg:col-span-3">
          <SectionCard
            icon={LayoutGrid}
            title="Category-wise Budgets"
            description={`Per-category limits for ${formatMonth(month)}`}
          >
            {isLoading ? (
              <div className="space-y-2.5">
                <Skeleton className="h-28 w-full rounded-xl" />
                <Skeleton className="h-28 w-full rounded-xl" />
                <Skeleton className="h-28 w-full rounded-xl" />
              </div>
            ) : (
              <div className="space-y-3.5">
                {rowModels.length === 0 && (
                  <EmptyState
                    icon={LayoutGrid}
                    title="No category budgets yet"
                    description="Add limits per category to see per-category utilization and alerts."
                    className="py-8"
                  />
                )}

                {rowModels.map((row) => (
                  <CategoryBudgetRow
                    key={row.categoryId}
                    row={row}
                    onLimitChange={(value) =>
                      commitDraft({
                        rows: rows.map((r) => (r.categoryId === row.categoryId ? { ...r, limit: value } : r)),
                      })
                    }
                    onRemove={() => setRemoveTarget({ categoryId: row.categoryId, name: row.name })}
                  />
                ))}

                {rowModels.length > 0 && limitValid && (
                  <div className="rounded-xl border border-border/60 bg-muted/20 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground">
                        Allocated{" "}
                        <span className={cn("font-semibold finora-numeric", overLimit ? "text-expense" : "text-foreground")}>
                          {fin.money(rowsTotal)}
                        </span>{" "}
                        of {fin.money(limitValue)} limit
                      </span>
                      <span className={cn("font-medium finora-numeric", overLimit ? "text-expense" : "text-muted-foreground")}>
                        {((rowsTotal / limitValue) * 100).toFixed(0)}%
                      </span>
                    </div>
                    <Progress
                      value={clamp((rowsTotal / limitValue) * 100, 0, 100)}
                      className={
                        overLimit
                          ? "h-1.5 bg-muted [&>[data-slot=progress-indicator]]:bg-expense"
                          : "h-1.5 bg-muted [&>[data-slot=progress-indicator]]:bg-primary"
                      }
                      aria-label="Share of monthly limit allocated to categories"
                    />
                  </div>
                )}

                <div className="rounded-xl border border-dashed border-border/70 bg-muted/10 p-3.5">
                  <p className="mb-2.5 text-xs font-semibold">Add Category Budget</p>
                  {categoriesLoading ? (
                    <Skeleton className="h-9 w-full" />
                  ) : addableCategories.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      All expense categories already have a budget for this month.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2 sm:flex-row" role="group" aria-label="Add category budget">
                      <Select value={newCategoryId} onValueChange={setNewCategoryId}>
                        <SelectTrigger className="h-9 w-full sm:flex-1" aria-label="Category to budget">
                          <SelectValue placeholder="Select category" />
                        </SelectTrigger>
                        <SelectContent>
                          {addableCategories.map((category) => (
                            <SelectItem key={category.id} value={category.id}>
                              {category.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <MoneyInput
                        value={newCategoryLimit}
                        onChange={setNewCategoryLimit}
                        ariaLabel="New category budget limit"
                        wrapperClassName="sm:w-32"
                        inputClassName="h-9 text-sm"
                      />
                      <Button
                        size="sm"
                        className="h-9"
                        onClick={handleAddRow}
                        disabled={!newCategoryId || !(Number(newCategoryLimit) > 0)}
                      >
                        <Plus size={14} className="mr-1.5" /> Add
                      </Button>
                    </div>
                  )}
                </div>

                <p className="text-[0.7rem] leading-relaxed text-muted-foreground">
                  Category edits are drafts — use the Save button in Monthly Budget Configuration to persist them.
                </p>
              </div>
            )}
          </SectionCard>
        </div>
      </div>

      {/* ---- Budget history ---- */}
      <SectionCard icon={History} title="Budget History" description="Limit vs actual spending, month over month">
        {historyLoading ? (
          <div className="space-y-4">
            <div className="h-36 animate-pulse rounded-xl bg-muted/40" />
            <div className="h-56 animate-pulse rounded-xl bg-muted/40" />
          </div>
        ) : !history || history.length === 0 ? (
          <EmptyState
            icon={History}
            title="No budget history yet"
            description="Save a monthly budget to start building your budget vs actual history."
          />
        ) : (
          <div className="space-y-5">
            <div className="md:hidden space-y-2">
              {historySortedDesc.map((item) => (
                <div
                  key={item.month}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-card/60 p-3.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">{formatMonth(item.month)}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Limit <span className="finora-numeric font-medium text-foreground">{fin.money(item.limit)}</span>
                      {" · "}
                      Spent <span className="finora-numeric font-medium text-expense">{fin.money(item.spent)}</span>
                    </p>
                  </div>
                  <Badge variant="secondary" className={cn("shrink-0 rounded-full", historyUtilClass(item.utilization))}>
                    {Math.round(item.utilization)}%
                  </Badge>
                </div>
              ))}
            </div>
            <div className="hidden md:block overflow-hidden rounded-xl border border-border/60">
              <Table className="min-w-[24rem]">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead>Month</TableHead>
                    <TableHead className="text-right">Limit</TableHead>
                    <TableHead className="text-right">Spent</TableHead>
                    <TableHead className="text-right">Utilization</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historySortedDesc.map((item) => (
                    <TableRow key={item.month}>
                      <TableCell className="font-medium">{formatMonth(item.month)}</TableCell>
                      <TableCell className="text-right finora-numeric">{fin.money(item.limit)}</TableCell>
                      <TableCell className="text-right finora-numeric text-expense">{fin.money(item.spent)}</TableCell>
                      <TableCell className="text-right">
                        <Badge
                          variant="secondary"
                          className={cn("rounded-full", historyUtilClass(item.utilization))}
                        >
                          {Math.round(item.utilization)}%
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div>
              <p className="mb-2 text-xs font-medium text-muted-foreground">Budget vs Actual Spending</p>
              <ResponsiveContainer width="100%" height={270}>
                <BarChart data={chartData} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                  />
                  <YAxis
                    width={60}
                    tickLine={false}
                    axisLine={false}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    tickFormatter={(value: number) => fin.money(value, { compact: true })}
                  />
                  <Tooltip content={<BudgetChartTip />} cursor={{ fill: "rgba(148, 163, 184, 0.08)" }} />
                  <Legend
                    iconType="circle"
                    iconSize={8}
                    formatter={(value: string) => (
                      <span className="text-xs text-muted-foreground">{value}</span>
                    )}
                  />
                  <Bar dataKey="limit" name="Budget" fill="#22d3ee" radius={[4, 4, 0, 0]} maxBarSize={26} />
                  <Bar dataKey="spent" name="Spent" fill="#fb7185" radius={[4, 4, 0, 0]} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {trendNote && (
              <div
                className={cn(
                  "flex items-start gap-3 rounded-xl border p-3.5",
                  trendNote.delta > 0
                    ? "border-expense/25 bg-expense/10"
                    : trendNote.delta < 0
                      ? "border-income/25 bg-income/10"
                      : "border-primary/25 bg-primary/10"
                )}
              >
                <span
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border",
                    trendNote.delta > 0
                      ? "border-expense/25 bg-expense/12 text-expense"
                      : trendNote.delta < 0
                        ? "border-income/25 bg-income/12 text-income"
                        : "border-primary/25 bg-primary/12 text-primary"
                  )}
                >
                  {trendNote.delta > 0 ? (
                    <TrendingUp size={15} aria-hidden="true" />
                  ) : trendNote.delta < 0 ? (
                    <TrendingDown size={15} aria-hidden="true" />
                  ) : (
                    <CheckCircle2 size={15} aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold">
                    {trendNote.delta > 0
                      ? `Spending is up ${Math.abs(trendNote.delta).toFixed(0)}% vs last month`
                      : trendNote.delta < 0
                        ? `Spending is down ${Math.abs(trendNote.delta).toFixed(0)}% vs last month`
                        : "Spending is steady vs last month"}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    {Math.round(trendNote.current.utilization)}% of budget used this month vs{" "}
                    {Math.round(trendNote.previous.utilization)}% in {formatMonth(trendNote.prevKey)}.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </SectionCard>

      <ConfirmDialog
        open={!!removeTarget}
        onOpenChange={(open) => !open && setRemoveTarget(null)}
        title="Remove this category budget?"
        description={
          removeTarget
            ? `Remove the budget for ${removeTarget.name}? Its transactions are unaffected.`
            : ""
        }
        confirmLabel="Remove"
        onConfirm={handleRemoveRow}
      />
    </div>
  );
}

// ---------- status body (mirrors the dashboard budget tracker) ----------

function BudgetStatusBody({ budget }: { budget: BudgetResponse }) {
  const fin = useFin();
  const pct = clamp(budget.utilization, 0, 100);
  const StatusIcon =
    budget.status === "ok" ? CheckCircle2 : budget.status === "exceeded" ? OctagonAlert : TriangleAlert;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[1.35rem] sm:text-2xl font-bold finora-numeric">
            {fin.money(budget.spent)}{" "}
            <span className="text-sm font-medium text-muted-foreground">of {fin.money(budget.limit)}</span>
          </p>
          <p className={cn("mt-1 inline-flex items-center gap-1.5 text-xs font-medium", STATUS_TEXT[budget.status])}>
            <StatusIcon size={13} aria-hidden="true" />
            {budget.status === "ok" && `${budget.utilization.toFixed(0)}% used · ${fin.money(budget.remaining)} remaining`}
            {budget.status === "warning" && "Warning: 80% of budget used"}
            {budget.status === "critical" && "Critical: budget limit reached"}
            {budget.status === "exceeded" && `Over budget by ${fin.money(Math.abs(budget.remaining))}`}
          </p>
        </div>
        <span
          className={cn(
            "flex h-11 w-11 items-center justify-center rounded-xl border text-sm font-bold finora-numeric",
            STATUS_CHIP[budget.status]
          )}
        >
          {Math.min(Math.round(budget.utilization), 999)}%
        </span>
      </div>

      <div className="relative">
        <Progress value={pct} className={MAIN_BAR[budget.status]} aria-label="Budget utilization" />
        <span
          className="absolute -top-1 h-5 w-0.5 rounded-full bg-primary/70"
          style={{ left: "50%" }}
          aria-hidden="true"
          title="50% of limit"
        />
        <span
          className="absolute -top-1 h-5 w-0.5 rounded-full bg-savings/70"
          style={{ left: "80%" }}
          aria-hidden="true"
          title="80% warning threshold"
        />
        <span
          className="absolute -top-1 h-5 w-0.5 rounded-full bg-expense/80"
          style={{ left: "100%" }}
          aria-hidden="true"
          title="100% limit"
        />
      </div>

      <div className="grid grid-cols-3 gap-2 text-center">
        {[
          { label: "Budget", value: fin.money(budget.limit), cls: "text-foreground" },
          { label: "Spent", value: fin.money(budget.spent), cls: "text-expense" },
          {
            label: "Remaining",
            value: fin.money(budget.remaining),
            cls: budget.remaining >= 0 ? "text-income" : "text-expense",
          },
        ].map((tile) => (
          <div key={tile.label} className="min-w-0 rounded-lg border border-border/60 bg-muted/25 px-1.5 py-2.5 sm:px-2">
            <p className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">{tile.label}</p>
            <p className={cn("mt-0.5 truncate text-xs font-semibold finora-numeric sm:text-sm", tile.cls)} title={tile.value}>
              {tile.value}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------- category budget row ----------

function CategoryBudgetRow({
  row,
  onLimitChange,
  onRemove,
}: {
  row: CategoryRowModel;
  onLimitChange: (value: string) => void;
  onRemove: () => void;
}) {
  const fin = useFin();
  const alert = row.status !== "ok";

  return (
    <div className="space-y-2.5 rounded-xl border border-border/60 bg-muted/15 p-3 sm:p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <CategoryBadge category={{ name: row.name, type: "EXPENSE", color: row.color }} />
          {row.unsaved && (
            <Badge
              variant="secondary"
              className="rounded-full border-primary/25 bg-primary/12 px-2 text-[0.65rem] font-medium text-primary"
            >
              Unsaved
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium finora-numeric text-muted-foreground">
            {Math.round(row.utilization)}%
          </span>
          <Badge variant="secondary" className={cn("rounded-full", STATUS_CHIP[row.status])}>
            {CATEGORY_CHIP_LABEL[row.status]}
          </Badge>
        </div>
      </div>

      <Progress
        value={clamp(row.utilization, 0, 100)}
        className={THIN_BAR[row.status]}
        aria-label={`${row.name} budget utilization`}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Spent <span className="font-semibold finora-numeric text-foreground">{fin.money(row.spent)}</span>
          {row.remaining >= 0 ? (
            <span> · {fin.money(row.remaining)} left</span>
          ) : (
            <span className="text-expense"> · over by {fin.money(Math.abs(row.remaining))}</span>
          )}
        </p>
        <div className="flex shrink-0 items-center gap-1.5">
          <MoneyInput
            value={row.limit}
            onChange={onLimitChange}
            ariaLabel={`${row.name} budget limit`}
            wrapperClassName="w-28 max-sm:w-20"
            inputClassName="h-8 text-xs"
          />
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 text-muted-foreground hover:text-expense"
            onClick={onRemove}
            aria-label={`Remove ${row.name} budget`}
          >
            <Trash2 size={14} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {alert && (
        <p
          className={cn(
            "flex items-center gap-1.5 text-xs font-medium",
            row.status === "warning" ? "text-savings" : "text-expense"
          )}
        >
          <TriangleAlert size={13} aria-hidden="true" />
          {row.status === "warning" && "80% of this category's budget used"}
          {row.status === "critical" && "Category limit reached — slow down spending here"}
          {row.status === "exceeded" && `Over this category's budget by ${fin.money(Math.abs(row.remaining))}`}
        </p>
      )}
    </div>
  );
}
