"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useCategories, useSaveTransaction } from "@/lib/hooks";
import { useYocaStore } from "@/lib/store";
import { QueuedOfflineError } from "@/lib/api";
import { dateKey, localTodayKey, getCurrencySymbol } from "@/lib/format";
import { CategoryIcon, useFin } from "@/components/yoca/shared";
import { CategoryManagerModal } from "@/components/yoca/category-manager-modal";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import { ArrowDownLeft, ArrowUpRight, CalendarDays, FileText, Pencil, Plus, Settings2 } from "lucide-react";

const schema = z.object({
  type: z.enum(["EXPENSE", "INCOME"]),
  amount: z
    .string()
    .min(1, "Enter an amount")
    .refine((v) => Number(v) > 0, "Amount must be greater than zero")
    .refine((v) => Number(v) <= 999_999_999, "Amount is too large")
    .refine((v) => Number.isFinite(Number(v)) && /^\d+(\.\d{1,2})?$/.test(v.replace(/,/g, "")), "Enter a valid amount (up to 2 decimals)"),
  categoryId: z.string().min(1, "Select a category"),
  date: z.string().min(1, "Select a date"),
  description: z.string().trim().min(1, "Description is required").max(120, "Keep it under 120 characters"),
  notes: z.string().max(500, "Keep notes under 500 characters").optional(),
});

type FormValues = z.infer<typeof schema>;

export function TransactionModal() {
  const { open, editTx, defaultType } = useYocaStore((s) => s.txModal);
  const closeTxModal = useYocaStore((s) => s.closeTxModal);
  const [manageOpen, setManageOpen] = useState(false);
  const saveTx = useSaveTransaction();
  const fin = useFin();

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { type: "EXPENSE", amount: "", categoryId: "", date: localTodayKey(), description: "", notes: "" },
  });

  const type = form.watch("type");
  const { data: categories, isLoading: catsLoading } = useCategories(type);

  // Reset the form whenever the modal opens (create vs edit).
  useEffect(() => {
    if (open) {
      form.reset({
        type: editTx?.type ?? defaultType,
        amount: editTx ? String(editTx.amount) : "",
        categoryId: editTx?.categoryId ?? "",
        date: editTx ? dateKey(editTx.date) : localTodayKey(),
        description: editTx?.description ?? "",
        notes: editTx?.notes ?? "",
      });
    }
  }, [open, editTx, defaultType, form]);

  // Clear category selection when the type changes (income sources ≠ expense categories).
  useEffect(() => {
    if (open) {
      const sub = form.watch((_, info) => {
        if (info.name === "type") {
          const current = form.getValues("categoryId");
          const belongs = (categories ?? []).some((c) => c.id === current);
          if (current && !belongs) form.setValue("categoryId", "");
        }
      });
      return () => sub.unsubscribe();
    }
  }, [open, form, categories]);

  const isEdit = Boolean(editTx);
  const cats = useMemo(() => categories ?? [], [categories]);

  const onSubmit = async (values: FormValues) => {
    try {
      await saveTx.mutateAsync({
        id: editTx?.id,
        type: values.type,
        amount: Number(values.amount.replace(/,/g, "")),
        description: values.description,
        notes: values.notes || undefined,
        date: values.date,
        categoryId: values.categoryId,
      });
      toast.success(
        isEdit
          ? `Transaction updated — all balances recalculated.`
          : `${values.type === "INCOME" ? "Income" : "Expense"} of ${fin.money(Number(values.amount))} recorded.`
      );
      closeTxModal();
    } catch (err) {
      if (err instanceof QueuedOfflineError) {
        toast.warning("Offline — saved locally. It will sync automatically when you're back online.");
        closeTxModal();
      } else {
        toast.error(err instanceof Error ? err.message : "Could not save the transaction.");
      }
    }
  };

  const err = (name: keyof FormValues) => {
    const e = form.formState.errors[name];
    return e?.message ? <p className="mt-1.5 text-xs text-destructive">{e.message}</p> : null;
  };

  return (
    <>
      <Dialog open={open} onOpenChange={(o) => (o ? null : closeTxModal())}>
        <DialogContent className="max-w-lg max-h-[92dvh] overflow-y-auto p-0 gap-0">
          <DialogHeader className="px-6 pt-6 pb-4 border-b border-border/70">
            <DialogTitle className="flex items-center gap-2.5 text-lg">
              <span className={cn(
                "flex h-9 w-9 items-center justify-center rounded-xl border",
                type === "INCOME" ? "bg-income/12 text-income border-income/25" : "bg-expense/12 text-expense border-expense/25"
              )}>
                {type === "INCOME" ? <ArrowDownLeft size={17} /> : <ArrowUpRight size={17} />}
              </span>
              {isEdit ? "Edit Transaction" : "Add Transaction"}
            </DialogTitle>
            <DialogDescription className="mt-1.5 text-xs leading-relaxed">
              {type === "INCOME"
                ? "Record money received. Income sources are kept separate from expense categories."
                : "Record money spent. Expense categories are kept separate from income sources."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="px-6 py-5 space-y-5">
            {/* Type toggle */}
            <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Transaction type">
              {(["EXPENSE", "INCOME"] as const).map((t) => {
                const active = type === t;
                return (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => form.setValue("type", t, { shouldValidate: false })}
                    className={cn(
                      "flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition-all",
                      t === "INCOME"
                        ? active
                          ? "border-income/60 bg-income/12 text-income shadow-md shadow-income/10"
                          : "border-border text-muted-foreground hover:border-income/40 hover:text-income"
                        : active
                          ? "border-expense/60 bg-expense/12 text-expense shadow-md shadow-expense/10"
                          : "border-border text-muted-foreground hover:border-expense/40 hover:text-expense"
                    )}
                  >
                    {t === "INCOME" ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                    {t === "INCOME" ? "Income" : "Expense"}
                  </button>
                );
              })}
            </div>

            {/* Amount */}
            <div>
              <Label htmlFor="tx-amount">Amount <span className="text-destructive">*</span></Label>
              <div className="relative mt-1.5">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-semibold pointer-events-none">
                  {getCurrencySymbol(fin.currency)}
                </span>
                <Input
                  id="tx-amount"
                  inputMode="decimal"
                  placeholder="0.00"
                  autoComplete="off"
                  className="pl-10 pr-16 h-12 text-lg font-semibold yoca-numeric"
                  {...form.register("amount")}
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[0.65rem] text-muted-foreground uppercase tracking-wider">
                  {fin.currency}
                </span>
              </div>
              {err("amount")}
            </div>

            {/* Category grid */}
            <div>
              <div className="flex items-center justify-between">
                <Label>{type === "INCOME" ? "Income Source" : "Category"} <span className="text-destructive">*</span></Label>
                <button
                  type="button"
                  onClick={() => setManageOpen(true)}
                  className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                >
                  <Settings2 size={12} /> Manage
                </button>
              </div>
              {catsLoading ? (
                <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}
                </div>
              ) : cats.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">No categories yet — create one first.</p>
              ) : (
                <ScrollArea className="mt-2 max-h-52 rounded-xl border border-border/60">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 p-2">
                    {cats.map((c) => {
                      const active = form.watch("categoryId") === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => form.setValue("categoryId", c.id, { shouldValidate: true })}
                          className={cn(
                            "flex flex-col items-center gap-1.5 rounded-lg border px-2 py-2.5 text-[0.7rem] font-medium transition-all text-center",
                            active ? "border-primary/60 bg-primary/10 shadow-sm" : "border-border/70 hover:border-primary/35 hover:bg-muted/40"
                          )}
                          style={active ? { borderColor: `${c.color ?? "#22d3ee"}99`, backgroundColor: `${c.color ?? "#22d3ee"}14` } : undefined}
                        >
                          <span
                            className="flex h-6.5 w-6.5 items-center justify-center rounded-md"
                            style={{ backgroundColor: `${c.color ?? "#64748b"}22`, color: c.color ?? "#64748b" }}
                          >
                            <CategoryIcon category={c} size={13} />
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

            {/* Date */}
            <div>
              <Label htmlFor="tx-date">Date <span className="text-destructive">*</span></Label>
              <div className="relative mt-1.5">
                <CalendarDays size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <Input id="tx-date" type="date" className="pl-9" {...form.register("date")} />
              </div>
              <p className="mt-1.5 text-[0.68rem] text-muted-foreground">Defaults to today. Past and future dates are allowed.</p>
              {err("date")}
            </div>

            {/* Description */}
            <div>
              <Label htmlFor="tx-desc">Description <span className="text-destructive">*</span></Label>
              <div className="relative mt-1.5">
                <FileText size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <Input id="tx-desc" placeholder={type === "INCOME" ? "e.g. October salary" : "e.g. Weekly groceries"} className="pl-9"
                  {...form.register("description")} />
              </div>
              {err("description")}
            </div>

            {/* Notes */}
            <div>
              <Label htmlFor="tx-notes">Notes <span className="text-muted-foreground font-normal">(optional)</span></Label>
              <Textarea id="tx-notes" rows={2} placeholder="Any additional details…" className="mt-1.5 resize-none" {...form.register("notes")} />
              {err("notes")}
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-2.5 pt-1">
              <Button type="button" variant="ghost" onClick={closeTxModal} disabled={saveTx.isPending}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveTx.isPending} className="font-semibold min-w-36">
                {saveTx.isPending ? "Saving…" : isEdit ? <><Pencil size={14} className="mr-1.5" /> Save Changes</> : <><Plus size={14} className="mr-1.5" /> Save Transaction</>}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <CategoryManagerModal
        open={manageOpen}
        onOpenChange={setManageOpen}
        defaultType={type}
      />
    </>
  );
}
