"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useAddGoalTransaction, useGoalTransactions } from "@/lib/hooks";
import type { Goal } from "@/lib/types";
import { ModalShell } from "@/components/finora/modal-shell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, useFin } from "@/components/finora/shared";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { localTodayKey, getCurrencySymbol, formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ArrowDownToLine, ArrowUpFromLine, Target } from "lucide-react";

const schema = z.object({
  type: z.enum(["CONTRIBUTION", "WITHDRAWAL"]),
  amount: z.string().refine((v) => Number(v) > 0, "Amount must be greater than zero").refine((v) => Number(v) <= 999_999_999, "Amount is too large"),
  date: z.string().min(1, "Select a date"),
  notes: z.string().max(300).optional(),
});

type FormValues = z.infer<typeof schema>;

export function GoalFundModal({ goal, open, onOpenChange }: { goal: Goal | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const addTx = useAddGoalTransaction();
  const fin = useFin();
  const { data: history, isLoading } = useGoalTransactions(open ? goal?.id ?? null : null);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { type: "CONTRIBUTION", amount: "", date: localTodayKey(), notes: "" },
  });

  // The mode (contribute/withdraw) IS the form's type field — no extra state,
  // so resetting the form on open resets the mode too.
  const mode = form.watch("type");

  useEffect(() => {
    if (open) {
      form.reset({ type: "CONTRIBUTION", amount: "", date: localTodayKey(), notes: "" });
    }
  }, [open, goal, form]);

  if (!goal) return null;
  const progress = goal.targetAmount > 0 ? Math.min(100, Math.round((goal.savedAmount / goal.targetAmount) * 100)) : 0;
  const remaining = Math.max(0, goal.targetAmount - goal.savedAmount);

  const onSubmit = async (values: FormValues) => {
    const amount = Number(values.amount);
    if (mode === "CONTRIBUTION" && goal.savedAmount + amount > goal.targetAmount) {
      form.setError("amount", { message: `Exceeds the target by ${(goal.savedAmount + amount - goal.targetAmount).toFixed(2)}. Raise the target first.` });
      return;
    }
    if (mode === "WITHDRAWAL" && amount > goal.savedAmount) {
      form.setError("amount", { message: `Only ${goal.savedAmount.toFixed(2)} is allocated to this goal.` });
      return;
    }
    try {
      const res = await addTx.mutateAsync({
        goalId: goal.id,
        type: mode,
        amount,
        date: values.date,
        notes: values.notes || null,
      });
      toast.success(
        mode === "CONTRIBUTION"
          ? `${fin.money(amount)} allocated — goal is now ${res.goal.progress}% funded.`
          : `${fin.money(amount)} withdrawn — ${fin.money(Math.max(0, goal.savedAmount - amount))} remains allocated.`
      );
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not record the goal transaction.");
    }
  };

  const err = (name: keyof FormValues) => {
    const e = form.formState.errors[name];
    return e?.message ? <p className="mt-1.5 text-xs text-destructive">{e.message}</p> : null;
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      icon={<Target size={17} />}
      iconClassName="bg-savings/12 text-savings border-savings/25"
      title={goal.name}
      description={`Allocating money to a goal never changes account balances — it earmarks savings you already hold${goal.accountName ? ` (in ${goal.accountName})` : ""}.`}
      submitLabel={mode === "CONTRIBUTION" ? "Add to Goal" : "Withdraw"}
      submitIcon={mode === "CONTRIBUTION" ? <ArrowDownToLine size={14} /> : <ArrowUpFromLine size={14} />}
      pending={addTx.isPending}
      onSubmit={() => void form.handleSubmit(onSubmit)()}
      size="md"
    >
      {/* Progress snapshot */}
      <div className="rounded-xl border border-border/70 bg-muted/25 p-3 sm:p-4">
        <div className="flex items-end justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[0.7rem] sm:text-xs text-muted-foreground">Allocated so far</p>
            <p className="mt-0.5 truncate text-base sm:text-lg font-bold finora-numeric">{fin.money(goal.savedAmount)}</p>
          </div>
          <div className="text-right shrink-0">
            <p className="text-[0.7rem] sm:text-xs text-muted-foreground">Target</p>
            <p className="mt-0.5 text-sm font-semibold finora-numeric">{fin.money(goal.targetAmount)}</p>
          </div>
        </div>
        <Progress value={progress} className="mt-2.5 h-2 sm:mt-3" />
        <div className="mt-1.5 flex items-center justify-between text-xs sm:mt-2">
          <span className="font-semibold text-savings">{progress}% funded</span>
          <span className="text-muted-foreground finora-numeric">{fin.money(remaining)} to go</span>
        </div>
      </div>

      {/* Contribute / Withdraw toggle */}
      <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Goal transaction type">
        {(["CONTRIBUTION", "WITHDRAWAL"] as const).map((t) => {
          const active = mode === t;
          return (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => form.setValue("type", t)}
              disabled={t === "WITHDRAWAL" && goal.savedAmount <= 0}
              className={cn(
                "flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed sm:px-4 sm:py-3 sm:text-sm",
                t === "CONTRIBUTION"
                  ? active
                    ? "border-savings/60 bg-savings/12 text-savings shadow-md shadow-savings/10"
                    : "border-border text-muted-foreground hover:border-savings/40 hover:text-savings"
                  : active
                    ? "border-expense/60 bg-expense/12 text-expense shadow-md shadow-expense/10"
                    : "border-border text-muted-foreground hover:border-expense/40 hover:text-expense"
              )}
            >
              {t === "CONTRIBUTION" ? <ArrowDownToLine size={15} /> : <ArrowUpFromLine size={15} />}
              {t === "CONTRIBUTION" ? "Add Money" : "Withdraw"}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <div>
          <Label htmlFor="gf-amount" className="text-xs sm:text-sm">Amount <span className="text-destructive">*</span></Label>
          <div className="relative mt-1 sm:mt-1.5">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-semibold pointer-events-none">
              {getCurrencySymbol(fin.currency)}
            </span>
            <Input id="gf-amount" inputMode="decimal" placeholder="0.00" className="pl-7 sm:pl-8 finora-numeric" {...form.register("amount")} />
          </div>
          {err("amount")}
        </div>
        <div>
          <Label htmlFor="gf-date" className="text-xs sm:text-sm">Date <span className="text-destructive">*</span></Label>
          <Input id="gf-date" type="date" className="mt-1 sm:mt-1.5" {...form.register("date")} />
          {err("date")}
        </div>
      </div>

      <div>
        <Label htmlFor="gf-notes" className="text-xs sm:text-sm">Notes <span className="text-muted-foreground font-normal">(optional)</span></Label>
        <Textarea id="gf-notes" rows={1} placeholder="e.g. Bonus allocation" className="mt-1 min-h-9 resize-none py-2 sm:mt-1.5" {...form.register("notes")} />
      </div>

      {/* Goal-wise savings history */}
      <div>
        <p className="text-[0.68rem] font-semibold uppercase tracking-wider text-muted-foreground sm:text-xs">Allocation History</p>
        <div className="mt-1.5 max-h-36 overflow-y-auto rounded-xl border border-border/70 bg-muted/15 p-1.5 sm:mt-2 sm:max-h-44">
          {isLoading ? (
            <div className="space-y-2 p-2">{[0, 1].map((i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
          ) : !history || history.transactions.length === 0 ? (
            <EmptyState icon={Target} title="No allocations yet" description="Add money to this goal to start tracking progress." className="py-6" />
          ) : (
            history.transactions.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs hover:bg-muted/40">
                <div className="min-w-0">
                  <p className={cn("font-semibold finora-numeric", t.type === "CONTRIBUTION" ? "text-income" : "text-expense")}>
                    {t.type === "CONTRIBUTION" ? "+" : "−"}{fin.money(t.amount)}
                  </p>
                  <p className="mt-0.5 truncate text-muted-foreground">{formatDate(t.date, "MMM dd, yyyy")}{t.notes ? ` · ${t.notes}` : ""}</p>
                </div>
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[0.62rem] font-medium", t.type === "CONTRIBUTION" ? "bg-income/10 text-income" : "bg-expense/10 text-expense")}>
                  {t.type === "CONTRIBUTION" ? "Added" : "Withdrawn"}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </ModalShell>
  );
}
