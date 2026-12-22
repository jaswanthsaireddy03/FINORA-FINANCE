"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useGoals } from "@/lib/hooks";
import { useFinoraStore } from "@/lib/store";
import type { Goal } from "@/lib/types";
import { safeDiv } from "@/lib/format";
import { EmptyState, SectionCard, useFin } from "@/components/finora/shared";

const GoalModal = dynamic(() => import("@/components/finora/goal-modal").then((m) => m.GoalModal), { ssr: false });
const GoalFundModal = dynamic(() => import("@/components/finora/goal-fund-modal").then((m) => m.GoalFundModal), { ssr: false });
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { CheckCircle2, Plus, Target } from "lucide-react";

export function GoalsSection() {
  const { data: goals, isLoading } = useGoals();
  const [modalOpen, setModalOpen] = useState(false);
  const [fundGoal, setFundGoal] = useState<Goal | null>(null);
  const [fundOpen, setFundOpen] = useState(false);
  const fin = useFin();
  const setView = useFinoraStore((s) => s.setView);

  const list = goals ?? [];

  return (
    <SectionCard
      icon={Target}
      title="Savings Goals"
      description="Allocated savings, tracked separately from balances"
      actions={
        <Button size="sm" variant="outline" className="max-sm:w-full" onClick={() => setView("savings")}>
          Manage
        </Button>
      }
    >
      {isLoading ? (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-1 sm:gap-3">
          {[0, 1].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
        </div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={Target}
          title="No savings goals yet"
          description="Create a goal — an emergency fund, a new laptop, a trip — and track your progress here."
          action={
            <Button size="sm" onClick={() => setModalOpen(true)} className="font-medium">
              <Plus size={14} className="mr-1.5" /> Create Goal
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-1 sm:gap-3">
          {list.map((g) => {
            const pct = Math.min(100, safeDiv(g.savedAmount, g.targetAmount) * 100);
            const done = g.savedAmount >= g.targetAmount;
            const remaining = Math.max(0, g.targetAmount - g.savedAmount);
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => { setFundGoal(g); setFundOpen(true); }}
                className="flex w-full min-w-0 flex-col justify-between rounded-xl border border-border/70 bg-card/60 p-3 text-left transition-colors hover:bg-muted/40 sm:p-3.5"
              >
                <div className="w-full min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-xs font-semibold sm:text-sm">{g.name}</span>
                    <span className="hidden shrink-0 text-xs font-semibold text-savings finora-numeric sm:inline">
                      {fin.money(g.savedAmount, { decimals: 0 })} / {fin.money(g.targetAmount, { decimals: 0 })}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[0.68rem] text-muted-foreground finora-numeric sm:hidden">
                    {fin.money(g.savedAmount, { compact: true, decimals: 0 })} / {fin.money(g.targetAmount, { compact: true, decimals: 0 })}
                  </p>
                  <div className="mt-0.5 hidden items-center gap-2 truncate text-[0.68rem] text-muted-foreground sm:flex">
                    {done && (
                      <Badge variant="secondary" className="gap-1 rounded-full bg-income/12 text-income border-income/25">
                        <CheckCircle2 size={11} /> Achieved
                      </Badge>
                    )}
                    <span className="truncate">
                      {g.targetDate ? `Target by ${fin.date(g.targetDate)}` : "Tap to allocate savings"}
                    </span>
                  </div>
                </div>
                <div className="mt-2.5 w-full">
                  <Progress value={pct} className="h-2 sm:h-1.5" />
                  <div className="mt-1.5 flex items-center justify-between gap-1 text-[0.62rem] text-muted-foreground sm:text-[0.65rem]">
                    <span className={cn("shrink-0 font-semibold", done ? "text-income" : "text-savings")}>
                      {pct.toFixed(0)}%<span className="hidden sm:inline"> funded</span>
                    </span>
                    <span className="truncate finora-numeric">
                      <span className="sm:hidden">{fin.money(remaining, { compact: true, decimals: 0 })} left</span>
                      <span className="hidden sm:inline">{fin.money(remaining, { decimals: 0 })} to go</span>
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {modalOpen && <GoalModal open={modalOpen} onOpenChange={setModalOpen} editGoal={null} />}
      {fundOpen && <GoalFundModal goal={fundGoal} open={fundOpen} onOpenChange={setFundOpen} />}
    </SectionCard>
  );
}
