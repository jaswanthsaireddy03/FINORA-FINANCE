"use client";

// Savings Goals tab (Module 5): goals with linked savings accounts, progress,
// contribute/withdraw and goal history. Goal allocations are earmarking only —
// they never change account balances, so nothing is double-counted.
import { useMemo } from "react";
import { useGoals, useDeleteGoal } from "@/lib/hooks";
import { toast } from "sonner";
import { ConfirmDialog, EmptyState, SectionCard, useFin } from "@/components/finora/shared";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SavingsActions } from "@/components/finora/savings/overview-tab";
import type { Goal } from "@/lib/types";
import { ArrowDownToLine, Pencil, Plus, Target, Trash2 } from "lucide-react";
import { useState } from "react";

export function GoalsTab({ actions }: { actions: SavingsActions }) {
  const fin = useFin();
  const { data: goals, isLoading } = useGoals();
  const deleteGoal = useDeleteGoal();
  const [deleteTarget, setDeleteTarget] = useState<Goal | null>(null);

  const list = useMemo(() => goals ?? [], [goals]);
  const totalSaved = list.reduce((s, g) => s + g.savedAmount, 0);

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteGoal.mutateAsync(deleteTarget.id);
      toast.success(`Goal "${deleteTarget.name}" removed.`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the goal.");
    }
  };

  return (
    <SectionCard
      icon={Target}
      title="Savings Goals"
      description={`${list.length} goal${list.length === 1 ? "" : "s"} · ${fin.money(totalSaved, { compact: true })} allocated — never double-counted with account balances`}
      actions={<Button size="sm" onClick={() => actions.openGoalEdit(null)}><Plus size={14} className="mr-1.5" /> New Goal</Button>}
    >
      {isLoading ? (
        <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-32 rounded-xl" />)}</div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={Target}
          title="No savings goals yet"
          description="Emergency Fund, Bike Purchase, Vacation, Home… create a goal and allocate savings toward it."
          action={<Button size="sm" onClick={() => actions.openGoalEdit(null)}><Plus size={14} className="mr-1.5" /> Create Goal</Button>}
        />
      ) : (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          {list.map((g) => {
            const progress = g.progress ?? 0;
            const complete = progress >= 100;
            return (
              <div key={g.id} className={cn(
                "flex min-w-0 flex-col rounded-xl border p-4 transition-colors",
                complete ? "border-savings/40 bg-savings/8" : "border-border/70 bg-card"
              )}>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                      complete ? "bg-savings/15 text-savings border-savings/30" : "bg-savings/12 text-savings border-savings/25"
                    )}>
                      <Target size={16} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{g.name}</p>
                      <p className="truncate text-[0.68rem] text-muted-foreground">
                        {g.accountName ? `Linked: ${g.accountName}` : "No linked account"}
                        {g.targetDate ? ` · by ${formatDate(g.targetDate, "MMM yyyy")}` : ""}
                      </p>
                    </div>
                  </div>
                  {complete && <Badge className="shrink-0 rounded-full bg-savings/15 text-savings border-savings/30 text-[0.62rem]">Complete</Badge>}
                </div>

                <div className="mt-3 flex items-end justify-between gap-2">
                  <p className="text-lg font-bold finora-numeric">{fin.money(g.savedAmount)}</p>
                  <p className="text-xs text-muted-foreground finora-numeric">of {fin.money(g.targetAmount)}</p>
                </div>
                <Progress value={progress} className="mt-2 h-2" />
                <div className="mt-1.5 flex items-center justify-between text-[0.65rem] text-muted-foreground">
                  <span className="font-medium text-savings">{progress}% funded</span>
                  <span className="finora-numeric">{fin.money(Math.max(0, g.targetAmount - g.savedAmount), { compact: true })} to go</span>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border/60 pt-3">
                  <Button size="sm" className="h-7 px-2.5 text-xs" onClick={() => actions.openGoalFund(g)}>
                    <ArrowDownToLine size={13} className="mr-1" /> Add / Withdraw
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 px-2.5 text-xs" onClick={() => actions.openGoalEdit(g)}>
                    <Pencil size={13} className="mr-1" /> Edit
                  </Button>
                  <Button size="sm" variant="ghost" className="ml-auto h-7 px-2.5 text-xs text-destructive hover:text-destructive" onClick={() => setDeleteTarget(g)}>
                    <Trash2 size={13} />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Remove "${deleteTarget?.name}"?`}
        description="The goal and its allocation history are removed. Account balances are unaffected (goals only earmark savings)."
        confirmLabel="Remove Goal"
        onConfirm={() => void confirmDelete()}
        loading={deleteGoal.isPending}
      />
    </SectionCard>
  );
}
