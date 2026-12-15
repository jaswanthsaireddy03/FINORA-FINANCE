"use client";

// Category-wise Budgets organized into 4 single-open accordion sections where
// only the expanded section's card list scrolls internally:
//  1. Within Budget (<80%)
//  2. Nearing Limit (80%..100%)
//  3. Over Budget (>100%)
//  4. Unallocated Spending (expense categories with spending but no configured budget)
import { useMemo, useState } from "react";
import { clamp, formatMonth, round2 } from "@/lib/format";
import type { BudgetResponse, CategoryBudgetInfo, UnallocatedCategorySpending } from "@/lib/types";
import { CategoryIcon, EmptyState, SectionCard, useFin } from "@/components/finora/shared";
import { BAR_CLASS, STATUS_CHIP, STATUS_LABEL, formatPct } from "@/components/finora/budget/budget-shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  LayoutGrid,
  OctagonAlert,
  Pencil,
  Plus,
  TriangleAlert,
} from "lucide-react";

type SectionKey = "within" | "nearing" | "over" | "unallocated";

export function BudgetCategoriesSection({
  month,
  budget,
  loading,
  onEditCategory,
  onSetupBudget,
}: {
  month: string;
  budget: BudgetResponse | undefined;
  loading: boolean;
  onEditCategory: (categoryId: string) => void;
  onSetupBudget: () => void;
}) {
  const fin = useFin();
  const [openGroup, setOpenGroup] = useState<SectionKey | null>("within");

  const toggleGroup = (k: SectionKey) =>
    setOpenGroup((prev) => (prev === k ? null : k));

  const groups = useMemo(() => {
    const allocated = budget?.categoryBudgets ?? [];
    return {
      within: allocated.filter((c) => c.status === "ok"),
      nearing: allocated.filter((c) => c.status === "warning" || c.status === "critical"),
      over: allocated.filter((c) => c.status === "exceeded"),
      unallocated: budget?.unallocatedCategories ?? [],
    };
  }, [budget]);

  const totalCount =
    groups.within.length +
    groups.nearing.length +
    groups.over.length +
    groups.unallocated.length;

  return (
    <SectionCard
      className="w-full"
      icon={LayoutGrid}
      title="Category-wise Budgets"
      description={
        budget?.hasBudget
          ? `${budget.categoryBudgets.length} allocated · ${fin.money(budget.unallocatedBudget)} unallocated budget`
          : `Spending by category for ${formatMonth(month)}`
      }
      actions={
        budget?.hasBudget ? (
          <Button size="sm" variant="outline" onClick={onSetupBudget}>
            <Plus size={14} className="mr-1.5" /> Manage Allocations
          </Button>
        ) : undefined
      }
    >
      {loading ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-xl" />
          ))}
        </div>
      ) : totalCount === 0 ? (
        <EmptyState
          icon={LayoutGrid}
          title="No category budgets or expenses yet"
          description="Allocate limits to expense categories or record an expense to see category-level tracking here."
          action={
            <Button size="sm" onClick={onSetupBudget}>
              <Plus size={14} className="mr-1.5" /> Allocate Categories
            </Button>
          }
          className="py-8"
        />
      ) : (
        <div
          className="divide-y divide-border/50"
          aria-label="Category-wise budgets list"
        >
          {/* 1. Within Budget */}
          <CategoryGroup
            title="Within Budget"
            subtitle="Below 80% used"
            icon={CheckCircle2}
            tone="ok"
            count={groups.within.length}
            open={openGroup === "within"}
            onToggle={() => toggleGroup("within")}
            emptyNote="No categories currently under 80%."
          >
            {groups.within.map((c) => (
              <AllocatedCategoryCard key={c.categoryId} item={c} onEdit={() => onEditCategory(c.categoryId)} />
            ))}
          </CategoryGroup>

          {/* 2. Nearing Limit */}
          <CategoryGroup
            title="Nearing Limit"
            subtitle="80% to 100% used"
            icon={TriangleAlert}
            tone="warning"
            count={groups.nearing.length}
            open={openGroup === "nearing"}
            onToggle={() => toggleGroup("nearing")}
            emptyNote="No categories nearing their limit."
          >
            {groups.nearing.map((c) => (
              <AllocatedCategoryCard key={c.categoryId} item={c} onEdit={() => onEditCategory(c.categoryId)} />
            ))}
          </CategoryGroup>

          {/* 3. Over Budget */}
          <CategoryGroup
            title="Over Budget"
            subtitle="Exceeded category limit"
            icon={OctagonAlert}
            tone="over"
            count={groups.over.length}
            open={openGroup === "over"}
            onToggle={() => toggleGroup("over")}
            emptyNote="No categories over budget."
          >
            {groups.over.map((c) => (
              <AllocatedCategoryCard key={c.categoryId} item={c} onEdit={() => onEditCategory(c.categoryId)} />
            ))}
          </CategoryGroup>

          {/* 4. Unallocated Spending */}
          <CategoryGroup
            title="Unallocated Spending"
            subtitle={
              groups.unallocated.length > 0
                ? `${fin.money(budget?.unallocatedSpent ?? 0)} spent without a category limit`
                : "Expense categories with no configured budget"
            }
            icon={CircleDashed}
            tone="neutral"
            count={groups.unallocated.length}
            open={openGroup === "unallocated"}
            onToggle={() => toggleGroup("unallocated")}
            emptyNote="All active spending categories have a configured budget."
          >
            {groups.unallocated.map((u) => (
              <UnallocatedCategoryCard
                key={u.categoryId}
                item={u}
                onAllocate={() => onEditCategory(u.categoryId)}
              />
            ))}
          </CategoryGroup>
        </div>
      )}
    </SectionCard>
  );
}

function CategoryGroup({
  title,
  subtitle,
  icon: Icon,
  tone,
  count,
  open,
  onToggle,
  emptyNote,
  children,
}: {
  title: string;
  subtitle: string;
  icon: typeof CheckCircle2;
  tone: "ok" | "warning" | "over" | "neutral";
  count: number;
  open: boolean;
  onToggle: () => void;
  emptyNote: string;
  children: React.ReactNode;
}) {
  const toneClasses = {
    ok: "border-income/20 bg-income/10 text-income",
    warning: "border-savings/20 bg-savings/10 text-savings",
    over: "border-expense/20 bg-expense/10 text-expense",
    neutral: "border-border/60 bg-muted/40 text-muted-foreground",
  }[tone];

  return (
    <div className="py-3 first:pt-0 last:pb-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted/30"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-md border",
              toneClasses
            )}
          >
            <Icon size={14} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold leading-tight text-foreground sm:text-sm">
              {title}
            </p>
            <p className="mt-0.5 truncate text-[0.7rem] leading-tight text-muted-foreground">
              {subtitle}
            </p>
          </div>
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Badge
            variant="secondary"
            className="min-w-[1.625rem] justify-center rounded-full px-2 py-0.5 text-[0.68rem] font-semibold finora-numeric"
          >
            {count}
          </Badge>
          {open ? (
            <ChevronDown size={15} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <ChevronRight size={15} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
        </div>
      </button>

      {open && (
        <div className="mt-2.5">
          {count === 0 ? (
            <p className="rounded-lg border border-dashed border-border/50 bg-muted/10 px-3 py-2.5 text-xs text-muted-foreground">
              {emptyNote}
            </p>
          ) : (
            <div className="finora-budget-scroll max-h-[360px] space-y-2.5 overflow-y-auto overflow-x-hidden pr-1.5 sm:max-h-[410px] sm:pr-2 lg:max-h-[430px]">
              {children}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function MetricCell({
  label,
  value,
  valueClassName,
  title,
}: {
  label: string;
  value: string;
  valueClassName?: string;
  title?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="whitespace-nowrap text-[0.68rem] font-medium leading-none text-muted-foreground">
        {label}
      </span>
      <span
        className={cn(
          "max-w-full truncate whitespace-nowrap text-xs font-semibold leading-snug finora-numeric tabular-nums text-foreground sm:text-[0.8125rem]",
          valueClassName
        )}
        title={title ?? value}
      >
        {value}
      </span>
    </div>
  );
}

function AllocatedCategoryCard({
  item,
  onEdit,
}: {
  item: CategoryBudgetInfo;
  onEdit: () => void;
}) {
  const fin = useFin();
  const isOver = item.spent > item.limit;
  const overspent = round2(item.spent - item.limit);
  const color = item.color ?? "#64748b";

  return (
    <div className="w-full rounded-xl border border-border/70 bg-card/75 p-3.5 transition-colors hover:border-border">
      {/* Top row: Category icon, name, status badge, edit button */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
            style={{ backgroundColor: `${color}1f`, color, borderColor: `${color}33` }}
          >
            <CategoryIcon category={{ name: item.name, type: "EXPENSE" }} size={15} />
          </span>
          <span
            className="min-w-0 truncate text-sm font-semibold leading-tight text-foreground"
            title={item.name}
          >
            {item.name}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Badge
            variant="secondary"
            className={cn(
              "shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[0.68rem] font-medium",
              STATUS_CHIP[item.status]
            )}
          >
            {STATUS_LABEL[item.status]}
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            onClick={onEdit}
            aria-label={`Edit ${item.name} allocation`}
            title="Edit allocation"
          >
            <Pencil size={14} />
          </Button>
        </div>
      </div>

      {/* Middle row: Uniform full-width progress bar */}
      <div className="mt-3">
        <Progress
          value={clamp(item.utilization, 0, 100)}
          className={cn("h-2 w-full", BAR_CLASS[item.status])}
          aria-label={`${item.name} budget progress`}
        />
      </div>

      {/* Bottom row: 4 equal aligned metric columns (2x2 on mobile, 4 columns on sm+) */}
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-border/40 pt-2.5 sm:grid-cols-4 sm:gap-3">
        <MetricCell label="Allocated" value={fin.money(item.limit)} />
        <MetricCell label="Spent" value={fin.money(item.spent)} />
        <MetricCell
          label={isOver ? "Overspent" : "Remaining"}
          value={isOver ? fin.money(overspent) : fin.money(item.remaining)}
          valueClassName={isOver ? "text-expense" : "text-income"}
        />
        <MetricCell
          label="Usage"
          value={formatPct(item.utilization)}
          valueClassName={
            item.status === "exceeded" || item.status === "critical"
              ? "text-expense"
              : item.status === "warning"
                ? "text-savings"
                : "text-foreground"
          }
        />
      </div>
    </div>
  );
}

function UnallocatedCategoryCard({
  item,
  onAllocate,
}: {
  item: UnallocatedCategorySpending;
  onAllocate: () => void;
}) {
  const fin = useFin();
  const color = item.color ?? "#64748b";

  return (
    <div className="w-full rounded-xl border border-border/70 bg-card/65 p-3.5 transition-colors hover:border-border">
      {/* Top row: Identical card anatomy */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border"
            style={{ backgroundColor: `${color}1f`, color, borderColor: `${color}33` }}
          >
            <CategoryIcon category={{ name: item.name, type: "EXPENSE" }} size={15} />
          </span>
          <span
            className="min-w-0 truncate text-sm font-semibold leading-tight text-foreground"
            title={item.name}
          >
            {item.name}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <Badge
            variant="secondary"
            className="shrink-0 whitespace-nowrap rounded-full border border-border/60 bg-muted/40 px-2.5 py-0.5 text-[0.68rem] font-medium text-muted-foreground"
          >
            Unallocated
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 rounded-lg text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            onClick={onAllocate}
            aria-label={`Set budget allocation for ${item.name}`}
            title="Set allocation"
          >
            <Pencil size={14} />
          </Button>
        </div>
      </div>

      {/* Middle row: Consistent progress bar showing share of monthly spending */}
      <div className="mt-3">
        <Progress
          value={clamp(item.shareOfSpent, 0, 100)}
          className="h-2 w-full bg-muted [&>[data-slot=progress-indicator]]:bg-muted-foreground/60"
          aria-label={`${item.name} share of total spending (${formatPct(item.shareOfSpent)})`}
        />
      </div>

      {/* Bottom row: Same 4 aligned metric columns */}
      <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 border-t border-border/40 pt-2.5 sm:grid-cols-4 sm:gap-3">
        <MetricCell
          label="Allocated"
          value="Not set"
          valueClassName="font-medium text-muted-foreground"
        />
        <MetricCell label="Spent" value={fin.money(item.spent)} />
        <MetricCell label="Remaining" value="—" valueClassName="text-muted-foreground" />
        <MetricCell
          label="Usage"
          value="—"
          title={`${formatPct(item.shareOfSpent)} of total monthly spending`}
          valueClassName="text-muted-foreground"
        />
      </div>
    </div>
  );
}
