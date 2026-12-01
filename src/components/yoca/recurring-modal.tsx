"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useCategories, useSaveRecurring } from "@/lib/hooks";
import { dateKey, localTodayKey } from "@/lib/format";
import type { Recurring, TxType, Frequency } from "@/lib/types";
import { FREQUENCY_LABELS } from "@/lib/constants";
import { CategoryIcon } from "@/components/yoca/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ArrowDownLeft, ArrowUpRight, CalendarDays, Repeat } from "lucide-react";

const schema = z.object({
  type: z.enum(["EXPENSE", "INCOME"]),
  amount: z.string().refine((v) => Number(v) > 0, "Amount must be greater than zero").refine((v) => Number(v) <= 999_999_999, "Amount is too large"),
  description: z.string().trim().min(1, "Description is required").max(120),
  categoryId: z.string().min(1, "Select a category"),
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]),
  startDate: z.string().min(1, "Select a start date"),
  notes: z.string().max(500).optional(),
});

type FormValues = z.infer<typeof schema>;

export function RecurringModal({ open, onOpenChange, editRecurring }: { open: boolean; onOpenChange: (o: boolean) => void; editRecurring?: Recurring | null }) {
  const saveRecurring = useSaveRecurring();
  const [type, setType] = useState<TxType>("EXPENSE");
  const { data: categories, isLoading: catsLoading } = useCategories(type);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { type: "EXPENSE", amount: "", description: "", categoryId: "", frequency: "MONTHLY", startDate: localTodayKey(), notes: "" },
  });

  useEffect(() => {
    if (open) {
      const t = editRecurring?.type ?? "EXPENSE";
      setType(t);
      form.reset({
        type: t,
        amount: editRecurring ? String(editRecurring.amount) : "",
        description: editRecurring?.description ?? "",
        categoryId: editRecurring?.categoryId ?? "",
        frequency: (editRecurring?.frequency ?? "MONTHLY") as Frequency,
        startDate: editRecurring ? dateKey(editRecurring.startDate) : localTodayKey(),
        notes: editRecurring?.notes ?? "",
      });
    }
  }, [open, editRecurring, form]);

  useEffect(() => {
    if (open) {
      const sub = form.watch((_, info) => {
        if (info.name === "type") {
          form.setValue("categoryId", "");
          setType(form.getValues("type"));
        }
      });
      return () => sub.unsubscribe();
    }
  }, [open, form]);

  const onSubmit = async (values: FormValues) => {
    try {
      await saveRecurring.mutateAsync({
        id: editRecurring?.id,
        type: values.type,
        amount: Number(values.amount),
        description: values.description,
        categoryId: values.categoryId,
        frequency: values.frequency,
        startDate: values.startDate,
        notes: values.notes || null,
      });
      toast.success(
        editRecurring
          ? "Recurring transaction updated."
          : `Recurring ${values.frequency.toLowerCase()} transaction created. It will post automatically when due.`
      );
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the recurring transaction.");
    }
  };

  const err = (name: keyof FormValues) => {
    const e = form.formState.errors[name];
    return e?.message ? <p className="mt-1.5 text-xs text-destructive">{e.message}</p> : null;
  };

  const cats = categories ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[92dvh] overflow-y-auto max-md:max-h-[94dvh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <span className={cn(
              "flex h-9 w-9 items-center justify-center rounded-xl border",
              type === "INCOME" ? "bg-income/12 text-income border-income/25" : "bg-expense/12 text-expense border-expense/25"
            )}>
              <Repeat size={16} />
            </span>
            {editRecurring ? "Edit Recurring Transaction" : "New Recurring Transaction"}
          </DialogTitle>
          <DialogDescription>
            Salary, rent, bills, subscriptions — YOCA posts them automatically on schedule. Each posting
            appears exactly once per period.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Transaction type">
            {(["EXPENSE", "INCOME"] as const).map((t) => {
              const active = type === t;
              return (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => form.setValue("type", t)}
                  className={cn(
                    "flex items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-semibold transition-all",
                    t === "INCOME"
                      ? active ? "border-income/60 bg-income/12 text-income" : "border-border text-muted-foreground hover:border-income/40"
                      : active ? "border-expense/60 bg-expense/12 text-expense" : "border-border text-muted-foreground hover:border-expense/40"
                  )}
                >
                  {t === "INCOME" ? <ArrowDownLeft size={15} /> : <ArrowUpRight size={15} />}
                  {t === "INCOME" ? "Income" : "Expense"}
                </button>
              );
            })}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="rec-amount">Amount <span className="text-destructive">*</span></Label>
              <Input id="rec-amount" inputMode="decimal" placeholder="0.00" className="mt-1.5 yoca-numeric font-semibold" {...form.register("amount")} />
              {err("amount")}
            </div>
            <div>
              <Label htmlFor="rec-freq">Frequency <span className="text-destructive">*</span></Label>
              <Select value={form.watch("frequency")} onValueChange={(v) => form.setValue("frequency", v as Frequency)}>
                <SelectTrigger id="rec-freq" className="mt-1.5"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(FREQUENCY_LABELS).map(([value, label]) => (
                    <SelectItem key={value} value={value}>{label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="rec-desc">Description <span className="text-destructive">*</span></Label>
            <Input id="rec-desc" placeholder="e.g. Monthly house rent" className="mt-1.5" {...form.register("description")} />
            {err("description")}
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label>{type === "INCOME" ? "Income Source" : "Category"} <span className="text-destructive">*</span></Label>
            </div>
            {catsLoading ? (
              <div className="mt-2 grid grid-cols-3 gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
            ) : (
              <ScrollArea className="mt-2 max-h-40 rounded-xl border border-border/60">
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-2">
                  {cats.map((c) => {
                    const active = form.watch("categoryId") === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => form.setValue("categoryId", c.id, { shouldValidate: true })}
                        className={cn(
                          "flex flex-col items-center gap-1 rounded-lg border px-2 py-2 text-[0.7rem] font-medium transition-all text-center",
                          active ? "border-primary/60 bg-primary/10" : "border-border/70 hover:border-primary/35 hover:bg-muted/40"
                        )}
                        style={active ? { borderColor: `${c.color ?? "#22d3ee"}99`, backgroundColor: `${c.color ?? "#22d3ee"}14` } : undefined}
                      >
                        <span className="flex h-6 w-6 items-center justify-center rounded-md" style={{ backgroundColor: `${c.color ?? "#64748b"}22`, color: c.color ?? "#64748b" }}>
                          <CategoryIcon category={c} size={12} />
                        </span>
                        <span className="leading-tight line-clamp-2">{c.name}</span>
                      </button>
                    );
                  })}
                </div>
              </ScrollArea>
            )}
            {err("categoryId")}
          </div>

          <div>
            <Label htmlFor="rec-start">First Occurrence <span className="text-destructive">*</span></Label>
            <div className="relative mt-1.5">
              <CalendarDays size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <Input id="rec-start" type="date" className="pl-9" {...form.register("startDate")} />
            </div>
            <p className="mt-1.5 text-[0.68rem] text-muted-foreground">Starts from this date; missed periods are not back-filled when resumed after a pause.</p>
            {err("startDate")}
          </div>

          <div>
            <Label htmlFor="rec-notes">Notes <span className="text-muted-foreground font-normal">(optional)</span></Label>
            <Textarea id="rec-notes" rows={2} className="mt-1.5 resize-none" placeholder="Details…" {...form.register("notes")} />
          </div>

          <div className="flex justify-end gap-2.5 pt-1 max-md:pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saveRecurring.isPending}>Cancel</Button>
            <Button type="submit" disabled={saveRecurring.isPending} className="font-semibold min-w-36">
              {saveRecurring.isPending ? "Saving…" : editRecurring ? "Save Changes" : "Create Recurring"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
