"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useAccounts, useSaveGoal } from "@/lib/hooks";
import { dateKey } from "@/lib/format";
import type { Goal } from "@/lib/types";
import { ModalShell } from "@/components/finora/modal-shell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Landmark, Pencil, Plus, Target } from "lucide-react";

const schema = z.object({
  name: z.string().trim().min(1, "Goal name is required").max(60),
  targetAmount: z.string().refine((v) => Number(v) > 0, "Target must be greater than zero").refine((v) => Number(v) <= 999_999_999, "Target is too large"),
  savedAmount: z.string().refine((v) => v === "" || (Number(v) >= 0 && Number.isFinite(Number(v))), "Enter a valid saved amount"),
  targetDate: z.string().optional(),
  description: z.string().max(300, "Keep it under 300 characters").optional(),
  accountId: z.string(),
});

type FormValues = z.infer<typeof schema>;

export function GoalModal({ open, onOpenChange, editGoal }: { open: boolean; onOpenChange: (o: boolean) => void; editGoal?: Goal | null }) {
  const saveGoal = useSaveGoal();
  const { data: accountsData } = useAccounts();
  const accounts = (accountsData?.accounts ?? []).filter((a) => a.isSavings);
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", targetAmount: "", savedAmount: "", targetDate: "", description: "", accountId: "" },
  });

  useEffect(() => {
    if (open) {
      form.reset({
        name: editGoal?.name ?? "",
        targetAmount: editGoal ? String(editGoal.targetAmount) : "",
        savedAmount: editGoal ? String(editGoal.savedAmount) : "",
        targetDate: editGoal?.targetDate ? dateKey(editGoal.targetDate) : "",
        description: editGoal?.description ?? "",
        accountId: editGoal?.accountId ?? "",
      });
    }
  }, [open, editGoal, form]);

  const onSubmit = async (values: FormValues) => {
    try {
      await saveGoal.mutateAsync({
        id: editGoal?.id,
        name: values.name,
        targetAmount: Number(values.targetAmount),
        savedAmount: Number(values.savedAmount || 0),
        targetDate: values.targetDate || null,
        description: values.description || null,
        accountId: values.accountId || null,
      });
      toast.success(editGoal ? "Goal updated." : `Goal "${values.name}" created.`);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the goal.");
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
      title={editGoal ? "Edit Savings Goal" : "New Savings Goal"}
      description="Track progress toward the things that matter to you."
      submitLabel={editGoal ? "Save Changes" : "Create Goal"}
      submitIcon={editGoal ? <Pencil size={14} /> : <Plus size={14} />}
      pending={saveGoal.isPending}
      onSubmit={() => void form.handleSubmit(onSubmit)()}
    >
      <div>
        <Label htmlFor="goal-name">Goal Name <span className="text-destructive">*</span></Label>
        <Input id="goal-name" placeholder="e.g. Emergency fund" className="mt-1.5" {...form.register("name")} />
        {err("name")}
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <div>
          <Label htmlFor="goal-target" className="text-xs sm:text-sm">Target Amount <span className="text-destructive">*</span></Label>
          <Input id="goal-target" inputMode="decimal" placeholder="50000" className="mt-1 sm:mt-1.5 finora-numeric" {...form.register("targetAmount")} />
          {err("targetAmount")}
        </div>
        <div>
          <Label htmlFor="goal-saved" className="text-xs sm:text-sm">Already Saved</Label>
          <Input id="goal-saved" inputMode="decimal" placeholder="0" className="mt-1 sm:mt-1.5 finora-numeric" {...form.register("savedAmount")} />
          {err("savedAmount")}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label htmlFor="goal-date" className="text-xs sm:text-sm">Target Date <span className="text-muted-foreground font-normal">(optional)</span></Label>
          <Input id="goal-date" type="date" className="mt-1 sm:mt-1.5" {...form.register("targetDate")} />
        </div>
        <div className="min-w-0">
          <Label htmlFor="goal-account" className="text-xs sm:text-sm">Linked Savings Account <span className="text-muted-foreground font-normal">(optional)</span></Label>
          <Select value={form.watch("accountId") || "none"} onValueChange={(v) => form.setValue("accountId", v === "none" ? "" : v)}>
            <SelectTrigger id="goal-account" className="mt-1 sm:mt-1.5 w-full">
              <SelectValue placeholder="No linked account" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">
                <span className="flex items-center gap-2"><Landmark size={12} className="text-muted-foreground" /> No linked account</span>
              </SelectItem>
              {accounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      <p className="-mt-1.5 text-[0.68rem] leading-snug text-muted-foreground sm:-mt-2">
        The link is informational — allocating money to goals never changes account balances, so savings are never counted twice.
      </p>
      <div>
        <Label htmlFor="goal-desc" className="text-xs sm:text-sm">Description <span className="text-muted-foreground font-normal">(optional)</span></Label>
        <Textarea id="goal-desc" rows={2} placeholder="Why this goal matters…" className="mt-1 sm:mt-1.5 resize-none" {...form.register("description")} />
        {err("description")}
      </div>
    </ModalShell>
  );
}
