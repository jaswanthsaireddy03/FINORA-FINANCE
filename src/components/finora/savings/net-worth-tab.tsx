"use client";

// Net Worth tab (Module 7.A): Net Worth = Total Assets − Total Liabilities.
// Assets = tracked bank balances + manual investments (outside accounts, so
// nothing double-counts). Liabilities = loans, credit cards, other debts.
import { useMemo, useState } from "react";
import { useNetWorth, useDeleteNetWorthItem } from "@/lib/hooks";
import { toast } from "sonner";
import { ConfirmDialog, EmptyState, SectionCard, useFin } from "@/components/finora/shared";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { SavingsActions } from "@/components/finora/savings/overview-tab";
import type { NetWorthItemInfo } from "@/lib/types";
import { ArrowDownRight, ArrowUpRight, Landmark, Pencil, Plus, Scale, Trash2, TrendingUp } from "lucide-react";

const CATEGORY_LABELS: Record<string, string> = {
  INVESTMENT: "Investment",
  PROPERTY: "Property / Gold",
  LOAN: "Loan",
  CREDIT_CARD: "Credit Card",
  OTHER: "Other",
};

export function NetWorthTab({ actions }: { actions: SavingsActions }) {
  const fin = useFin();
  const { data, isLoading } = useNetWorth();
  const deleteItem = useDeleteNetWorthItem();
  const [deleteTarget, setDeleteTarget] = useState<NetWorthItemInfo | null>(null);

  const assets = useMemo(() => (data?.items ?? []).filter((i) => i.kind === "ASSET"), [data]);
  const liabilities = useMemo(() => (data?.items ?? []).filter((i) => i.kind === "LIABILITY"), [data]);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteItem.mutateAsync(deleteTarget.id);
      toast.success("Item removed — net worth recalculated.");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not remove the item.");
    }
  };

  return (
    <div className="space-y-5">
      {/* Net worth headline */}
      <SectionCard
        icon={Scale}
        title="Net Worth"
        description="Total assets minus total liabilities"
        actions={<Button size="sm" onClick={() => actions.openNetWorthModal()}><Plus size={14} className="mr-1.5" /> Add Item</Button>}
      >
        {isLoading ? (
          <Skeleton className="h-12 w-52" />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
              <div>
                <p className={cn("text-3xl font-bold finora-numeric", (data?.netWorth ?? 0) >= 0 ? "text-primary" : "text-destructive")}>
                  {fin.money(data?.netWorth ?? 0)}
                </p>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <TrendingUp size={12} />
                  {(data?.netWorth ?? 0) >= 0 ? "Positive net worth" : "Negative net worth — liabilities exceed assets"}
                </p>
              </div>
            </div>

            {/* Assets vs liabilities breakdown */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <BreakdownCard label="Bank Accounts" value={data?.assets.accounts ?? 0} tone="income" />
              <BreakdownCard label="Investments" value={data?.assets.investments ?? 0} tone="income" />
              <BreakdownCard label="Other Assets" value={data?.assets.other ?? 0} tone="income" />
              <BreakdownCard label="Total Assets" value={data?.assets.total ?? 0} tone="income" strong />
              <BreakdownCard label="Total Liabilities" value={data?.liabilities.total ?? 0} tone="expense" strong />
            </div>
            <p className="text-[0.68rem] leading-relaxed text-muted-foreground">
              Bank balances are counted once here. Manually added investments must be OUTSIDE your tracked accounts — FINORA reminds you when adding them.
            </p>
          </div>
        )}
      </SectionCard>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Assets list */}
        <SectionCard
          icon={ArrowUpRight}
          title="Assets"
          description={`${fin.money(data?.assets.total ?? 0, { compact: true })} total`}
          actions={<Button size="sm" variant="outline" onClick={() => actions.openNetWorthModal(null, "ASSET")}><Plus size={14} className="mr-1.5" /> Add</Button>}
        >
          <ItemList
            items={assets}
            loading={isLoading}
            tone="income"
            emptyTitle="No manual assets"
            emptyDescription="Investments, property or gold held outside your tracked accounts."
            onEdit={(i) => actions.openNetWorthModal(i)}
            onDelete={setDeleteTarget}
          />
        </SectionCard>

        {/* Liabilities list */}
        <SectionCard
          icon={ArrowDownRight}
          title="Liabilities"
          description={`${fin.money(data?.liabilities.total ?? 0, { compact: true })} outstanding`}
          actions={<Button size="sm" variant="outline" onClick={() => actions.openNetWorthModal(null, "LIABILITY")}><Plus size={14} className="mr-1.5" /> Add</Button>}
        >
          <ItemList
            items={liabilities}
            loading={isLoading}
            tone="expense"
            emptyTitle="No liabilities tracked"
            emptyDescription="Add loans, credit-card outstanding balances and other debts."
            onEdit={(i) => actions.openNetWorthModal(i)}
            onDelete={setDeleteTarget}
          />
        </SectionCard>
      </div>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Delete "${deleteTarget?.name}"?`}
        description="Net worth recalculates automatically after removal."
        confirmLabel="Delete Item"
        onConfirm={() => void confirmDelete()}
        loading={deleteItem.isPending}
      />
    </div>
  );
}

function BreakdownCard({ label, value, tone, strong }: { label: string; value: number; tone: "income" | "expense"; strong?: boolean }) {
  const fin = useFin();
  return (
    <div className={cn(
      "rounded-xl border p-3.5",
      strong ? (tone === "income" ? "border-income/30 bg-income/8" : "border-expense/30 bg-expense/8") : "border-border/70 bg-muted/20"
    )}>
      <p className="truncate text-[0.62rem] font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className={cn("mt-1 finora-numeric font-bold", strong ? "text-lg" : "text-sm", tone === "income" ? "text-income" : "text-expense")}>
        {fin.money(value, { compact: true })}
      </p>
    </div>
  );
}

function ItemList({
  items, loading, tone, emptyTitle, emptyDescription, onEdit, onDelete,
}: {
  items: NetWorthItemInfo[];
  loading: boolean;
  tone: "income" | "expense";
  emptyTitle: string;
  emptyDescription: string;
  onEdit: (item: NetWorthItemInfo) => void;
  onDelete: (item: NetWorthItemInfo) => void;
}) {
  const fin = useFin();
  if (loading) return <div className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>;
  if (items.length === 0) return <EmptyState icon={Landmark} title={emptyTitle} description={emptyDescription} />;
  return (
    <div className="divide-y divide-border/60">
      {items.map((item) => (
        <div key={item.id} className="flex items-center gap-3 py-2.5">
          <span className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
            tone === "income" ? "bg-income/12 text-income" : "bg-expense/12 text-expense"
          )}>
            <Landmark size={15} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{item.name}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {CATEGORY_LABELS[item.category] ?? item.category}{item.notes ? ` · ${item.notes}` : ""}
            </p>
          </div>
          <p className={cn("shrink-0 text-sm font-semibold finora-numeric", tone === "income" ? "text-income" : "text-expense")}>
            {fin.money(item.amount)}
          </p>
          <div className="flex shrink-0 gap-0.5">
            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Edit ${item.name}`} onClick={() => onEdit(item)}>
              <Pencil size={13} />
            </Button>
            <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive hover:text-destructive" aria-label={`Delete ${item.name}`} onClick={() => onDelete(item)}>
              <Trash2 size={13} />
            </Button>
          </div>
        </div>
      ))}
    </div>
  );
}
