"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
import { cn } from "@/lib/utils";
import { ArrowDownLeft, ArrowUpRight, CalendarDays, Check, FileText, Loader2, Pencil, Plus, Settings2 } from "lucide-react";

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
  // Scroll-affordance for the category grid: show a soft fade while more
  // categories exist below the fold of the grid's own scroll area.
  const catScrollRef = useRef<HTMLDivElement>(null);
  const [catsAtBottom, setCatsAtBottom] = useState(true);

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

  // Re-evaluate whether the category grid is scrollable (and where) whenever
  // the modal opens or the category list changes.
  useEffect(() => {
    const el = catScrollRef.current;
    if (!el) return;
    setCatsAtBottom(el.scrollHeight - el.clientHeight <= 8);
  }, [open, cats, type]);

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
        {/* Flex-column shell: fixed header, scrollable form body, fixed footer.
            overflow-hidden guarantees no child can ever paint outside the modal. */}
        <DialogContent
          className="flex w-[calc(100%-24px)] max-w-[calc(100%-24px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[500px] max-h-[92dvh] sm:max-h-[90vh] lg:max-h-[85vh]"
        >
          <form onSubmit={form.handleSubmit(onSubmit)} noValidate className="flex min-h-0 flex-1 flex-col">
            {/* 1. Header — always visible */}
            <DialogHeader className="shrink-0 border-b border-border/70 px-5 pt-5 pb-4 sm:px-6 sm:pt-6">
              <DialogTitle className="flex items-center gap-2.5 pr-8 text-lg">
                <span className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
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

            {/* 2–7. Form body — the only vertically scrolling area */}
            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">
              {/* 2. Expense / Income selection */}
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

              {/* 3. Amount */}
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
                    className="h-12 pl-10 pr-16 text-lg font-semibold yoca-numeric"
                    {...form.register("amount")}
                  />
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[0.65rem] text-muted-foreground uppercase tracking-wider">
                    {fin.currency}
                  </span>
                </div>
                {err("amount")}
              </div>

              {/* 4. Category — compact grid with its own independent scroll area */}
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
                  <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-16 rounded-lg" />)}
                  </div>
                ) : cats.length === 0 ? (
                  <p className="mt-2 text-xs text-muted-foreground">No categories yet — create one first.</p>
                ) : (
                  <div className="relative mt-2 rounded-xl border border-border/60">
                    {/* max-height + overflow on the SAME element: reliable clamping
                        and independent scrolling — the old ScrollArea's percentage
                        viewport height was the cause of the overlap bug. */}
                    <div
                      ref={catScrollRef}
                      className="max-h-[190px] overflow-y-auto overscroll-contain p-1.5"
                      onScroll={(e) => {
                        const el = e.currentTarget;
                        setCatsAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight <= 8);
                      }}
                    >
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        {cats.map((c) => {
                          const active = form.watch("categoryId") === c.id;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => form.setValue("categoryId", c.id, { shouldValidate: true })}
                              className={cn(
                                "flex h-16 flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-1.5 text-center text-[0.7rem] font-medium leading-tight transition-all",
                                active
                                  ? "border-primary bg-primary/12 text-foreground shadow-sm"
                                  : "border-border/70 text-muted-foreground hover:border-primary/40 hover:bg-primary/5 hover:text-foreground"
                              )}
                            >
                              <span
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md"
                                style={{ backgroundColor: `${c.color ?? "#64748b"}1f`, color: c.color ?? "#64748b" }}
                              >
                                {active ? <Check size={14} /> : <CategoryIcon category={c} size={14} />}
                              </span>
                              <span className="line-clamp-2 w-full break-words">{c.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                    {/* Scroll affordance: soft fade hinting more categories below.
                        Fades out once the grid is scrolled to its end. */}
                    <div
                      aria-hidden="true"
                      className={cn(
                        "pointer-events-none absolute inset-x-0 bottom-0 h-6 rounded-b-xl bg-gradient-to-t from-background via-background/85 to-transparent transition-opacity duration-200",
                        catsAtBottom ? "opacity-0" : "opacity-100"
                      )}
                    />
                  </div>
                )}
                {err("categoryId")}
              </div>

              {/* 5. Date */}
              <div>
                <Label htmlFor="tx-date">Date <span className="text-destructive">*</span></Label>
                <div className="relative mt-1.5">
                  <CalendarDays size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input id="tx-date" type="date" className="pl-9" {...form.register("date")} />
                </div>
                {err("date")}
              </div>

              {/* 6. Description */}
              <div>
                <Label htmlFor="tx-desc">Description <span className="text-destructive">*</span></Label>
                <div className="relative mt-1.5">
                  <FileText size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input id="tx-desc" placeholder={type === "INCOME" ? "e.g. October salary" : "e.g. Weekly groceries"} className="pl-9"
                    {...form.register("description")} />
                </div>
                {err("description")}
              </div>

              {/* 7. Notes (optional) */}
              <div>
                <Label htmlFor="tx-notes">Notes <span className="text-muted-foreground font-normal">(optional)</span></Label>
                <Textarea id="tx-notes" rows={2} placeholder="Any additional details…" className="mt-1.5 resize-none" {...form.register("notes")} />
                {err("notes")}
              </div>
            </div>

            {/* 8. Footer — always visible, separated by a subtle top border */}
            <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-border/70 bg-background px-5 py-4 sm:px-6">
              <Button type="button" variant="ghost" onClick={closeTxModal} disabled={saveTx.isPending}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveTx.isPending} className="min-w-36 font-semibold">
                {saveTx.isPending ? (
                  <><Loader2 size={14} className="mr-1.5 animate-spin" /> Saving…</>
                ) : isEdit ? (
                  <><Pencil size={14} className="mr-1.5" /> Save Changes</>
                ) : (
                  <><Plus size={14} className="mr-1.5" /> Save Transaction</>
                )}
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
