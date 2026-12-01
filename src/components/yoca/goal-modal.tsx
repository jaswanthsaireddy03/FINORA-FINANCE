"use client";

import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useSaveGoal } from "@/lib/hooks";
import { dateKey } from "@/lib/format";
import type { Goal } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CalendarDays, Target } from "lucide-react";

const schema = z.object({
  name: z.string().trim().min(1, "Goal name is required").max(60),
  targetAmount: z.string().refine((v) => Number(v) > 0, "Target must be greater than zero").refine((v) => Number(v) <= 999_999_999, "Target is too large"),
  savedAmount: z.string().refine((v) => v === "" || (Number(v) >= 0 && Number.isFinite(Number(v))), "Enter a valid saved amount"),
  targetDate: z.string().optional(),
  description: z.string().max(300, "Keep it under 300 characters").optional(),
});

type FormValues = z.infer<typeof schema>;

export function GoalModal({ open, onOpenChange, editGoal }: { open: boolean; onOpenChange: (o: boolean) => void; editGoal?: Goal | null }) {
  const saveGoal = useSaveGoal();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", targetAmount: "", savedAmount: "", targetDate: "", description: "" },
  });

  useEffect(() => {
    if (open) {
      form.reset({
        name: editGoal?.name ?? "",
        targetAmount: editGoal ? String(editGoal.targetAmount) : "",
        savedAmount: editGoal ? String(editGoal.savedAmount) : "",
        targetDate: editGoal?.targetDate ? dateKey(editGoal.targetDate) : "",
        description: editGoal?.description ?? "",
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md max-h-[92dvh] overflow-y-auto max-md:max-h-[94dvh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-savings/12 text-savings border border-savings/25">
              <Target size={16} />
            </span>
            {editGoal ? "Edit Savings Goal" : "New Savings Goal"}
          </DialogTitle>
          <DialogDescription>Track progress toward the things that matter to you.</DialogDescription>
        </DialogHeader>

        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div>
            <Label htmlFor="goal-name">Goal Name <span className="text-destructive">*</span></Label>
            <Input id="goal-name" placeholder="e.g. Emergency fund" className="mt-1.5" {...form.register("name")} />
            {err("name")}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="goal-target">Target Amount <span className="text-destructive">*</span></Label>
              <Input id="goal-target" inputMode="decimal" placeholder="50000" className="mt-1.5 yoca-numeric" {...form.register("targetAmount")} />
              {err("targetAmount")}
            </div>
            <div>
              <Label htmlFor="goal-saved">Already Saved</Label>
              <Input id="goal-saved" inputMode="decimal" placeholder="0" className="mt-1.5 yoca-numeric" {...form.register("savedAmount")} />
              {err("savedAmount")}
            </div>
          </div>
          <div>
            <Label htmlFor="goal-date">Target Date <span className="text-muted-foreground font-normal">(optional)</span></Label>
            <div className="relative mt-1.5">
              <CalendarDays size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <Input id="goal-date" type="date" className="pl-9" {...form.register("targetDate")} />
            </div>
          </div>
          <div>
            <Label htmlFor="goal-desc">Description <span className="text-muted-foreground font-normal">(optional)</span></Label>
            <Textarea id="goal-desc" rows={2} placeholder="Why this goal matters…" className="mt-1.5 resize-none" {...form.register("description")} />
            {err("description")}
          </div>
          <div className="flex justify-end gap-2.5 pt-1 max-md:pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saveGoal.isPending}>Cancel</Button>
            <Button type="submit" disabled={saveGoal.isPending} className="font-semibold min-w-32">
              {saveGoal.isPending ? "Saving…" : editGoal ? "Save Changes" : "Create Goal"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
