"use client";

// Clean Monthly Budget Setup / Edit modal:
//  - Monthly Budget Limit + optional description
//  - Category-wise budget allocations with live Unallocated calculation
//  - Validation blocking over-allocation (sum > limit) with exact excess message
//  - Copy Previous Month, Reset Draft, and Leave-with-Unsaved-Changes confirmation
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useSaveBudget } from "@/lib/hooks";
import { addMonths, clamp, formatMonth, round2 } from "@/lib/format";
import type { BudgetResponse, Category } from "@/lib/types";
import { ModalShell } from "@/components/finora/modal-shell";
import { CategoryIcon, ConfirmDialog, useFin } from "@/components/finora/shared";
import { MoneyInput } from "@/components/finora/budget/budget-shared";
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
import { cn } from "@/lib/utils";
import { Copy, Plus, RotateCcw, Save, Settings2, Trash2, TriangleAlert } from "lucide-react";

interface AllocationRow {
  categoryId: string;
  limit: string;
}

function buildRowsFromBudget(budget: BudgetResponse | undefined): AllocationRow[] {
  return (budget?.categoryBudgets ?? []).map((cb) => ({
    categoryId: cb.categoryId,
    limit: String(cb.limit),
  }));
}

export function BudgetSetupModal({
  open,
  onOpenChange,
  month,
  budget,
  prevBudget,
  categories,
  focusCategoryId,
  startWithCopy = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  month: string;
  budget: BudgetResponse | undefined;
  prevBudget: BudgetResponse | undefined;
  categories: Category[];
  focusCategoryId?: string | null;
  startWithCopy?: boolean;
}) {
  const fin = useFin();
  const saveBudget = useSaveBudget();
  const prevMonth = useMemo(() => addMonths(month, -1), [month]);

  const initialSource = startWithCopy && prevBudget?.hasBudget ? prevBudget : budget;
  const initialRows = buildRowsFromBudget(initialSource);
  const initialAddCategory =
    !startWithCopy && focusCategoryId && !initialRows.some((r) => r.categoryId === focusCategoryId)
      ? focusCategoryId
      : "";

  const [limit, setLimit] = useState(() => (initialSource?.hasBudget ? String(initialSource.limit) : ""));
  const [description, setDescription] = useState(() => initialSource?.description ?? "");
  const [rows, setRows] = useState<AllocationRow[]>(() => initialRows);
  const [newCategoryId, setNewCategoryId] = useState(() => initialAddCategory);
  const [newCategoryAmount, setNewCategoryAmount] = useState("");
  const [newRowError, setNewRowError] = useState<string | null>(null);
  const [limitTouched, setLimitTouched] = useState(false);
  const [discardPromptOpen, setDiscardPromptOpen] = useState(false);

  const limitInputRef = useRef<HTMLInputElement>(null);
  const rowInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const resetToSaved = () => {
    setLimit(budget?.hasBudget ? String(budget.limit) : "");
    setDescription(budget?.description ?? "");
    setRows(buildRowsFromBudget(budget));
    setNewCategoryId("");
    setNewCategoryAmount("");
    setNewRowError(null);
    setLimitTouched(false);
  };

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      if (focusCategoryId && rowInputRefs.current[focusCategoryId]) {
        rowInputRefs.current[focusCategoryId]?.focus();
      } else {
        limitInputRef.current?.focus();
      }
    }, 180);
    return () => window.clearTimeout(t);
  }, [open, focusCategoryId]);

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const parsedLimit = Number(limit);
  const limitValid = limit.trim() !== "" && Number.isFinite(parsedLimit) && parsedLimit >= 1;

  const rowErrors = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rows) {
      if (r.limit.trim() === "") {
        map.set(r.categoryId, "Enter an amount or remove this category.");
        continue;
      }
      const n = Number(r.limit);
      if (!Number.isFinite(n) || n <= 0) {
        map.set(r.categoryId, "Allocation must be greater than 0.");
      }
    }
    return map;
  }, [rows]);

  const normalizedRows = useMemo(
    () =>
      rows
        .map((r) => ({ categoryId: r.categoryId, amount: Number(r.limit) }))
        .filter((r) => Number.isFinite(r.amount) && r.amount > 0)
        .map((r) => ({ categoryId: r.categoryId, limit: round2(r.amount) })),
    [rows]
  );

  const allocatedTotal = useMemo(
    () => round2(normalizedRows.reduce((sum, r) => sum + r.limit, 0)),
    [normalizedRows]
  );

  const unallocated = limitValid ? round2(parsedLimit - allocatedTotal) : 0;
  const overAllocated = limitValid && allocatedTotal > round2(parsedLimit);
  const excessAmount = overAllocated ? round2(allocatedTotal - parsedLimit) : 0;

  const addableCategories = useMemo(() => {
    const used = new Set(rows.map((r) => r.categoryId));
    return categories.filter((c) => !used.has(c.id));
  }, [categories, rows]);

  const isDirty = useMemo(() => {
    const savedLimit = budget?.hasBudget ? String(budget.limit) : "";
    const savedDesc = budget?.description ?? "";
    if (limit.trim() !== savedLimit) return true;
    if (description.trim() !== savedDesc) return true;
    const savedSig = (budget?.categoryBudgets ?? [])
      .map((cb) => `${cb.categoryId}=${round2(cb.limit)}`)
      .sort()
      .join(",");
    const draftSig = rows
      .map((r) => `${r.categoryId}=${r.limit.trim()}`)
      .sort()
      .join(",");
    return savedSig !== draftSig;
  }, [budget, limit, description, rows]);

  const requestClose = (nextOpen: boolean) => {
    if (!nextOpen && isDirty && !saveBudget.isPending) {
      setDiscardPromptOpen(true);
      return;
    }
    onOpenChange(nextOpen);
  };

  const handleCopyPrevious = () => {
    if (!prevBudget?.hasBudget) return;
    setLimit(String(prevBudget.limit));
    setDescription(prevBudget.description ?? "");
    setRows(buildRowsFromBudget(prevBudget));
    setNewRowError(null);
    setLimitTouched(false);
    toast.success(`Loaded ${formatMonth(prevMonth)} configuration — review and save.`);
  };

  const handleAddAllocation = () => {
    if (!newCategoryId) {
      setNewRowError("Select an expense category.");
      return;
    }
    const n = Number(newCategoryAmount);
    if (!newCategoryAmount.trim() || !Number.isFinite(n) || n <= 0) {
      setNewRowError("Enter an allocation amount greater than 0.");
      return;
    }
    if (rows.some((r) => r.categoryId === newCategoryId)) {
      setNewRowError("This category is already allocated.");
      return;
    }
    setRows((prev) => [...prev, { categoryId: newCategoryId, limit: String(round2(n)) }]);
    setNewCategoryId("");
    setNewCategoryAmount("");
    setNewRowError(null);
  };

  const handleSave = async () => {
    setLimitTouched(true);
    if (!limitValid) {
      limitInputRef.current?.focus();
      return;
    }
    if (rowErrors.size > 0 || overAllocated) return;

    try {
      await saveBudget.mutateAsync({
        month,
        limit: round2(parsedLimit),
        description: description.trim() || null,
        categoryBudgets: normalizedRows,
      });
      toast.success(`Budget for ${formatMonth(month)} saved.`);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the budget.");
    }
  };

  const allocSharePct = limitValid && parsedLimit > 0 ? clamp((allocatedTotal / parsedLimit) * 100, 0, 100) : 0;

  return (
    <>
      <ModalShell
        open={open}
        onOpenChange={requestClose}
        size="lg"
        icon={<Settings2 size={17} />}
        iconClassName="border-primary/25 bg-primary/12 text-primary"
        title={budget?.hasBudget ? `Edit Budget · ${formatMonth(month)}` : `Set Budget · ${formatMonth(month)}`}
        description="Configure your monthly spending limit and optional category allocations."
        submitLabel={saveBudget.isPending ? "Saving…" : "Save Changes"}
        submitIcon={<Save size={14} />}
        pending={saveBudget.isPending}
        submitDisabled={overAllocated || rowErrors.size > 0 || (limitTouched && !limitValid)}
        onSubmit={() => void handleSave()}
        footerExtra={
          <div className="flex flex-wrap items-center gap-2">
            {prevBudget?.hasBudget && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={handleCopyPrevious}
              >
                <Copy size={13} className="mr-1.5" />
                Copy {formatMonth(prevMonth)}
              </Button>
            )}
            {isDirty && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 text-xs text-muted-foreground"
                onClick={resetToSaved}
              >
                <RotateCcw size={13} className="mr-1.5" />
                Reset Draft
              </Button>
            )}
          </div>
        }
      >
        {/* 1. Monthly Budget Limit & Description */}
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div>
            <Label htmlFor="setup-budget-limit">
              Monthly Budget Limit <span className="text-destructive">*</span>
            </Label>
            <MoneyInput
              id="setup-budget-limit"
              inputRef={limitInputRef}
              value={limit}
              onChange={(v) => setLimit(v)}
              onBlur={() => setLimitTouched(true)}
              ariaLabel="Monthly budget limit"
              placeholder="20000"
              wrapperClassName="mt-1.5"
              inputClassName="h-10 text-base font-semibold"
              invalid={limitTouched && !limitValid}
            />
            {limitTouched && !limitValid && (
              <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-expense">
                <TriangleAlert size={12} aria-hidden="true" /> Enter a monthly budget of at least 1.
              </p>
            )}
          </div>
          <div>
            <Label htmlFor="setup-budget-desc">
              Budget Description <span className="font-normal text-muted-foreground">(optional)</span>
            </Label>
            <Input
              id="setup-budget-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={200}
              placeholder="e.g. Monthly household & bills"
              className="mt-1.5 h-10"
            />
          </div>
        </div>

        {/* 2. Allocation Summary */}
        <div
          className={cn(
            "space-y-2.5 rounded-xl border p-3.5",
            overAllocated ? "border-expense/40 bg-expense/8" : "border-border/70 bg-muted/25"
          )}
        >
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="min-w-0">
              <p className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">Monthly Limit</p>
              <p className="mt-0.5 truncate text-sm font-bold finora-numeric">
                {limitValid ? fin.money(parsedLimit) : "—"}
              </p>
            </div>
            <div className="min-w-0 border-x border-border/60 px-1">
              <p className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">Allocated</p>
              <p className={cn("mt-0.5 truncate text-sm font-bold finora-numeric", overAllocated && "text-expense")}>
                {fin.money(allocatedTotal)}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[0.65rem] uppercase tracking-wider text-muted-foreground">
                {overAllocated ? "Exceeds By" : "Unallocated"}
              </p>
              <p
                className={cn(
                  "mt-0.5 truncate text-sm font-bold finora-numeric",
                  overAllocated ? "text-expense" : "text-primary"
                )}
              >
                {limitValid ? (overAllocated ? fin.money(excessAmount) : fin.money(unallocated)) : "—"}
              </p>
            </div>
          </div>

          {limitValid && (
            <Progress
              value={allocSharePct}
              className={
                overAllocated
                  ? "h-1.5 bg-muted [&>[data-slot=progress-indicator]]:bg-expense"
                  : "h-1.5 bg-muted [&>[data-slot=progress-indicator]]:bg-primary"
              }
              aria-label="Category allocation share of monthly budget"
            />
          )}

          {overAllocated ? (
            <p className="flex items-start gap-1.5 text-xs font-medium text-expense">
              <TriangleAlert size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
              Your category allocations exceed the monthly budget by {fin.money(excessAmount)}. Reduce the
              allocations or increase your monthly budget.
            </p>
          ) : limitValid ? (
            <p className="text-[0.7rem] text-muted-foreground">
              Unallocated Budget = Monthly Budget ({fin.money(parsedLimit)}) − Total Category Allocations (
              {fin.money(allocatedTotal)}) = <span className="font-semibold text-foreground">{fin.money(unallocated)}</span>
              . You can save even when part of your budget stays unallocated.
            </p>
          ) : null}
        </div>

        {/* 3. Category Allocations List */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Category Allocations ({rows.length})
            </Label>
          </div>

          {rows.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/70 bg-muted/15 px-3.5 py-3 text-xs text-muted-foreground">
              No category allocations added yet. Add categories below to track per-category limits.
            </p>
          ) : (
            <div className="space-y-2">
              {rows.map((row) => {
                const cat = categoryMap.get(row.categoryId);
                const name = cat?.name ?? budget?.categoryBudgets.find((c) => c.categoryId === row.categoryId)?.name ?? "Category";
                const color = cat?.color ?? budget?.categoryBudgets.find((c) => c.categoryId === row.categoryId)?.color ?? null;
                const err = rowErrors.get(row.categoryId);
                const highlighted = focusCategoryId === row.categoryId;

                return (
                  <div
                    key={row.categoryId}
                    className={cn(
                      "rounded-xl border bg-card/70 p-2.5 transition-colors",
                      err
                        ? "border-expense/45"
                        : highlighted
                          ? "border-primary/50 bg-primary/5"
                          : "border-border/70"
                    )}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
                        style={{
                          backgroundColor: `${color ?? "#64748b"}1f`,
                          color: color ?? "#64748b",
                          borderColor: `${color ?? "#64748b"}33`,
                        }}
                      >
                        <CategoryIcon category={{ name, type: "EXPENSE" }} size={15} />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
                      <MoneyInput
                        id={`alloc-${row.categoryId}`}
                        inputRef={(el) => {
                          rowInputRefs.current[row.categoryId] = el;
                        }}
                        value={row.limit}
                        onChange={(v) =>
                          setRows((prev) =>
                            prev.map((r) => (r.categoryId === row.categoryId ? { ...r, limit: v } : r))
                          )
                        }
                        ariaLabel={`${name} allocation`}
                        wrapperClassName="w-28 sm:w-32 shrink-0"
                        inputClassName="h-9 text-sm"
                        invalid={Boolean(err)}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 text-muted-foreground hover:text-expense"
                        onClick={() => setRows((prev) => prev.filter((r) => r.categoryId !== row.categoryId))}
                        aria-label={`Remove ${name} allocation`}
                      >
                        <Trash2 size={14} />
                      </Button>
                    </div>
                    {err && (
                      <p className="mt-1.5 pl-10 text-[0.7rem] font-medium text-expense">{err}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* 4. Add Category Allocation */}
          <div className="rounded-xl border border-dashed border-border/80 bg-muted/15 p-3">
            <p className="mb-2 text-xs font-semibold">Add Category Allocation</p>
            {addableCategories.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                All existing expense categories already have an allocation.
              </p>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Select
                    value={newCategoryId}
                    onValueChange={(v) => {
                      setNewCategoryId(v);
                      setNewRowError(null);
                    }}
                  >
                    <SelectTrigger className="h-9 w-full sm:flex-1" aria-label="Select expense category">
                      <SelectValue placeholder="Choose expense category" />
                    </SelectTrigger>
                    <SelectContent>
                      {addableCategories.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="flex gap-2">
                    <MoneyInput
                      value={newCategoryAmount}
                      onChange={(v) => {
                        setNewCategoryAmount(v);
                        setNewRowError(null);
                      }}
                      ariaLabel="New category allocation amount"
                      placeholder="Amount"
                      wrapperClassName="flex-1 sm:w-32"
                      inputClassName="h-9 text-sm"
                    />
                    <Button type="button" size="sm" className="h-9 shrink-0 px-3" onClick={handleAddAllocation}>
                      <Plus size={14} className="mr-1" /> Add
                    </Button>
                  </div>
                </div>
                {newRowError && <p className="text-xs font-medium text-expense">{newRowError}</p>}
              </div>
            )}
          </div>
        </div>
      </ModalShell>

      <ConfirmDialog
        open={discardPromptOpen}
        onOpenChange={setDiscardPromptOpen}
        title="Discard unsaved budget changes?"
        description="You have unapplied changes to this month's budget configuration. Leaving now will discard them."
        confirmLabel="Discard Changes"
        onConfirm={() => {
          setDiscardPromptOpen(false);
          onOpenChange(false);
        }}
      />
    </>
  );
}
