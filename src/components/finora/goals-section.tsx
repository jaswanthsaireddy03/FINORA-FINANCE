"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useDeleteGoal, useGoals } from "@/lib/hooks";
import type { Goal } from "@/lib/types";
import { safeDiv } from "@/lib/format";
import { ConfirmDialog, EmptyState, SectionCard, useFin } from "@/components/finora/shared";
import { GoalModal } from "@/components/finora/goal-modal";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { CheckCircle2, Pencil, Plus, Target, Trash2 } from "lucide-react";

export function GoalsSection() {
  const { data: goals, isLoading } = useGoals();
  const deleteGoal = useDeleteGoal();
  const [modalOpen, setModalOpen] = useState(false);
  const [editGoal, setEditGoal] = useState<Goal | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Goal | null>(null);
  const fin = useFin();

  const list = goals ?? [];

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteGoal.mutateAsync(deleteTarget.id);
      toast.success("Goal deleted.");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the goal.");
    }
  };

  return (
    <SectionCard
      icon={Target}
      title="Savings Goals"
      description="Progress toward your targets"
      actions={
        <Button size="sm" variant="outline" onClick={() => { setEditGoal(null); setModalOpen(true); }}>
          <Plus size={14} className="mr-1.5" /> New Goal
        </Button>
      }
    >
      {isLoading ? (
        <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={Target}
          title="No savings goals yet"
          description="Create a goal — an emergency fund, a new laptop, a trip — and track your progress here."
          action={
            <Button size="sm" onClick={() => { setEditGoal(null); setModalOpen(true); }} className="font-medium">
              <Plus size={14} className="mr-1.5" /> Create Goal
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {list.map((g) => {
            const pct = Math.min(100, safeDiv(g.savedAmount, g.targetAmount) * 100);
            const done = g.savedAmount >= g.targetAmount;
            return (
              <div key={g.id} className="rounded-xl border border-border/70 bg-card/60 p-4 group">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-semibold truncate">{g.name}</p>
                      {done && (
                        <Badge variant="secondary" className="gap-1 rounded-full bg-income/12 text-income border-income/25">
                          <CheckCircle2 size={11} /> Achieved
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground finora-numeric">
                      {fin.money(g.savedAmount, { decimals: 0 })} of {fin.money(g.targetAmount, { decimals: 0 })}
                      {g.targetDate && <> · by {fin.date(g.targetDate)}</>}
                    </p>
                  </div>
                  <div className="flex gap-0.5 opacity-60 group-hover:opacity-100 transition-opacity">
                    <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Edit ${g.name}`} onClick={() => { setEditGoal(g); setModalOpen(true); }}>
                      <Pencil size={13} />
                    </Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" aria-label={`Delete ${g.name}`} onClick={() => setDeleteTarget(g)}>
                      <Trash2 size={13} />
                    </Button>
                  </div>
                </div>
                <div className="mt-3">
                  <Progress value={pct} className="h-2.5" />
                  <div className="mt-1.5 flex items-center justify-between text-[0.68rem] text-muted-foreground">
                    <span className={cn("font-semibold", done ? "text-income" : "text-savings")}>
                      {done ? "Completed!" : `${pct.toFixed(0)}% funded`}
                    </span>
                    <span>{fin.money(Math.max(0, g.targetAmount - g.savedAmount), { decimals: 0 })} to go</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <GoalModal open={modalOpen} onOpenChange={setModalOpen} editGoal={editGoal} />
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Delete "${deleteTarget?.name}"?`}
        description="The goal and its progress will be removed. This does not affect your transactions."
        confirmLabel="Delete Goal"
        onConfirm={() => void confirmDelete()}
        loading={deleteGoal.isPending}
      />
    </SectionCard>
  );
}
