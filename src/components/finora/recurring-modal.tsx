"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useAccounts, useCategories, useSaveRecurring } from "@/lib/hooks";
import { dateKey, localTodayKey, getCurrencySymbol } from "@/lib/format";
import type { Recurring, TxType, Frequency } from "@/lib/types";
import { FREQUENCY_LABELS } from "@/lib/constants";
import { CategoryIcon, useFin } from "@/components/finora/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ArrowDownLeft, ArrowUpRight, CalendarDays, Check, Loader2, Pencil, Plus, Repeat, Wallet } from "lucide-react";

const schema = z.object({
  type: z.enum(["EXPENSE", "INCOME"]),
  amount: z.string().refine((v) => Number(v) > 0, "Amount must be greater than zero").refine((v) => Number(v) <= 999_999_999, "Amount is too large"),
  description: z.string().trim().min(1, "Description is required").max(120),
  categoryId: z.string().min(1, "Select a category"),
  accountId: z.string(), // "" = unassigned (no tracked account)
  frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]),
  startDate: z.string().min(1, "Select a start date"),
  notes: z.string().max(500).optional(),
});

type FormValues = z.infer<typeof schema>;

/* Layout contract (same proven pattern as TransactionModal):
 * ┌──────────────────────────────────────────────┐  DialogContent  — flex column,
 * │  HEADER (row 1: auto)                        │  overflow-hidden, p-0, gap-0.
 * │ ──────────────────────────────────────────── │  form is an explicit CSS GRID
 * │  BODY (row 2: minmax(0,1fr))  ← scrolls      │  with rows [auto minmax(0,1fr)
 * │   ├ Expense/Income toggle                    │  auto]: the middle track is
 * │   ├ Amount · Frequency                       │  hard-clamped to the remaining
 * │   ├ Description                              │  space, so its content can
 * │   ├ Category box ─ grid scroll ≤ row clamp   │  never push the footer out or
 * │   ├ First Occurrence                         │  paint behind other fields.
 * │   └ Notes                                    │  The category grid has its own
 * ├──────────────────────────────────────────────┤  max-height + overflow on the
 * │  FOOTER (row 3: auto) — always visible       │  SAME element → independent
 * └──────────────────────────────────────────────┘  scrolling, no overlap.     */
export function RecurringModal({ open, onOpenChange, editRecurring }: { open: boolean; onOpenChange: (o: boolean) => void; editRecurring?: Recurring | null }) {
  const saveRecurring = useSaveRecurring();
  const fin = useFin();
  // Scroll affordances: soft fades hinting more content below the fold of
  // (a) the category grid's own scroll area and (b) the form body scroll area.
  const catScrollRef = useRef<HTMLDivElement>(null);
  const [catsAtBottom, setCatsAtBottom] = useState(true);
  const [bodyAtBottom, setBodyAtBottom] = useState(true);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { type: "EXPENSE", amount: "", description: "", categoryId: "", accountId: "", frequency: "MONTHLY", startDate: localTodayKey(), notes: "" },
  });

  const type = form.watch("type");
  const categoryId = form.watch("categoryId");
  const accountId = form.watch("accountId");
  const { data: categories, isLoading: catsLoading } = useCategories(type);
  const { data: accountsData, isLoading: accountsLoading } = useAccounts();
  const accounts = useMemo(
    () => (accountsData?.accounts ?? []).filter((a) => a.status === "ACTIVE" || a.id === editRecurring?.accountId),
    [accountsData, editRecurring?.accountId]
  );

  // Keep the focused field visible above the mobile keyboard: the modal body is
  // the only scroll container, so a short delayed scrollIntoView keeps the
  // active input in view (the footer is grid-pinned and never scrolls away).
  const keepVisible = (e: React.FocusEvent<HTMLElement>) => {
    window.setTimeout(() => e.target?.scrollIntoView({ block: "center", behavior: "smooth" }), 200);
  };

  // Reset the form whenever the modal opens (create vs edit).
  useEffect(() => {
    if (open) {
      const t = (editRecurring?.type ?? "EXPENSE") as TxType;
      form.reset({
        type: t,
        amount: editRecurring ? String(editRecurring.amount) : "",
        description: editRecurring?.description ?? "",
        categoryId: editRecurring?.categoryId ?? "",
        accountId: editRecurring?.accountId ?? "",
        frequency: (editRecurring?.frequency ?? "MONTHLY") as Frequency,
        startDate: editRecurring ? dateKey(editRecurring.startDate) : localTodayKey(),
        notes: editRecurring?.notes ?? "",
      });
    }
  }, [open, editRecurring, form]);

  // Clear the category selection when the type no longer matches it
  // (income sources ≠ expense categories), but keep it when it still belongs.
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

  // Re-evaluate whether the category grid is scrollable whenever the modal
  // opens or the category list changes.
  useEffect(() => {
    const el = catScrollRef.current;
    if (!el) return;
    setCatsAtBottom(el.scrollHeight - el.clientHeight <= 8);
  }, [open, categories, type]);

  // When the modal opens, the body always starts at the top (fresh mount),
  // so the bottom fade only shows once there is content below the fold.
  useEffect(() => {
    if (open) setBodyAtBottom(false);
  }, [open]);

  const onSubmit = async (values: FormValues) => {
    try {
      await saveRecurring.mutateAsync({
        id: editRecurring?.id,
        type: values.type,
        amount: Number(values.amount),
        description: values.description,
        categoryId: values.categoryId,
        accountId: values.accountId || null,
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
      {/* Shell: flex column with overflow-hidden so no child can ever paint
          outside the modal. On phones (<768px) the base Dialog renders this
          as an edge-to-edge bottom sheet; sm+ keeps the centered 520px dialog. */}
      <DialogContent
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:w-[520px] sm:max-w-[520px] max-h-[92dvh] sm:max-h-[90vh] lg:max-h-[85vh]"
      >
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          noValidate
          className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)_auto]"
        >
          {/* ── Row 1: Header — always visible, never scrolls away ── */}
          <DialogHeader className="border-b border-border/70 px-5 pt-5 pb-4 sm:px-6 sm:pt-6">
            <DialogTitle className="flex items-center gap-2.5 pr-8 text-lg">
              <span className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
                type === "INCOME" ? "bg-income/12 text-income border-income/25" : "bg-expense/12 text-expense border-expense/25"
              )}>
                <Repeat size={17} />
              </span>
              {editRecurring ? "Edit Recurring Transaction" : "New Recurring Transaction"}
            </DialogTitle>
            <DialogDescription className="mt-1.5 text-xs leading-relaxed">
              Salary, rent, bills, subscriptions — FINORA posts them automatically on schedule, exactly once per period.
            </DialogDescription>
          </DialogHeader>

          {/* ── Row 2: Form body — the ONLY vertically scrolling area ── */}
          <div className="relative min-h-0">
            <div
              className="h-full space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6"
              onScroll={(e) => {
                const el = e.currentTarget;
                setBodyAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight <= 8);
              }}
            >
              {/* Expense / Income selection */}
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

              {/* Amount + Frequency */}
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <Label htmlFor="rec-amount">Amount <span className="text-destructive">*</span></Label>
                  <div className="relative mt-1.5">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-semibold pointer-events-none">
                      {getCurrencySymbol(fin.currency)}
                    </span>
                    <Input
                      id="rec-amount"
                      inputMode="decimal"
                      placeholder="0.00"
                      autoComplete="off"
                      className="h-11 pl-9 pr-3 font-semibold finora-numeric"
                      {...form.register("amount")}
                      onFocus={keepVisible}
                    />
                  </div>
                  {err("amount")}
                </div>
                <div className="min-w-0">
                  <Label htmlFor="rec-freq">Frequency <span className="text-destructive">*</span></Label>
                  <Select value={form.watch("frequency")} onValueChange={(v) => form.setValue("frequency", v as Frequency)}>
                    <SelectTrigger id="rec-freq" className="mt-1.5 h-11 w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {Object.entries(FREQUENCY_LABELS).map(([value, label]) => (
                        <SelectItem key={value} value={value}>{label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Description */}
              <div>
                <Label htmlFor="rec-desc">Description <span className="text-destructive">*</span></Label>
                <Input
                  id="rec-desc"
                  placeholder={type === "INCOME" ? "e.g. Monthly salary" : "e.g. Monthly house rent"}
                  className="mt-1.5"
                  {...form.register("description")}
                  onFocus={keepVisible}
                />
                {err("description")}
              </div>

              {/* Account (optional bank account where recurring posts) */}
              <div>
                <Label htmlFor="rec-account">
                  Account <span className="text-muted-foreground font-normal">(optional)</span>
                </Label>
                {accountsLoading ? (
                  <Skeleton className="mt-1.5 h-11 w-full" />
                ) : accounts.length === 0 ? (
                  <p className="mt-1.5 rounded-lg border border-dashed border-border/70 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
                    No tracked accounts yet — recurring transactions stay unassigned. Create accounts in Savings → Accounts.
                  </p>
                ) : (
                  <>
                    <Select value={accountId || "none"} onValueChange={(v) => form.setValue("accountId", v === "none" ? "" : v)}>
                      <SelectTrigger id="rec-account" className="mt-1.5 h-11 w-full">
                        <SelectValue placeholder="No tracked account" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No tracked account</SelectItem>
                        {accounts.map((a) => (
                          <SelectItem key={a.id} value={a.id} disabled={a.status !== "ACTIVE"}>
                            <span className="flex items-center gap-2">
                              <Wallet size={12} className={a.isSavings ? "text-savings" : "text-muted-foreground"} />
                              <span className="truncate">
                                {a.name}{a.status !== "ACTIVE" ? " (inactive)" : ""}
                              </span>
                              <span className="ml-auto text-muted-foreground finora-numeric">{fin.money(a.balance, { compact: true })}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="mt-1.5 text-[0.68rem] leading-snug text-muted-foreground">
                      {type === "INCOME"
                        ? "Account where each recurring income will be deposited."
                        : "Account from which each recurring expense will be deducted."}
                    </p>
                  </>
                )}
              </div>

              {/* Category — compact grid in its own hard-clamped scroll box */}
              <div>
                <Label>{type === "INCOME" ? "Income Source" : "Category"} <span className="text-destructive">*</span></Label>
                {catsLoading ? (
                  <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-14 rounded-lg" />)}
                  </div>
                ) : cats.length === 0 ? (
                  <p className="mt-2 text-xs text-muted-foreground">No categories yet — create one from the Categories manager first.</p>
                ) : (
                  <div className="relative mt-2 overflow-hidden rounded-xl border border-border bg-muted/20">
                    {/* max-height + overflow-y on the SAME element: hard clamp
                        sized to exactly FULL card rows (mobile 2 rows = 130px,
                        desktop 3 rows = 192px), so the grid always cuts at a
                        row boundary — never mid-card — and extra categories
                        scroll INSIDE this box. It can never grow into the
                        First Occurrence / Notes sections below. */}
                    <div
                      ref={catScrollRef}
                      className="max-h-[130px] overflow-y-auto overscroll-contain p-1.5 sm:max-h-[192px]"
                      onScroll={(e) => {
                        const el = e.currentTarget;
                        setCatsAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight <= 8);
                      }}
                    >
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        {cats.map((c) => {
                          const active = categoryId === c.id;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => form.setValue("categoryId", c.id, { shouldValidate: true })}
                              aria-pressed={active}
                              title={c.name}
                              className={cn(
                                "flex h-14 flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-1 text-center transition-all",
                                active
                                  ? "border-primary bg-primary/12 text-foreground shadow-sm"
                                  : "border-transparent text-muted-foreground hover:border-primary/40 hover:bg-primary/5 hover:text-foreground"
                              )}
                            >
                              <span
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
                                style={{ backgroundColor: `${c.color ?? "#64748b"}1f`, color: c.color ?? "#64748b" }}
                              >
                                {active ? <Check size={13} /> : <CategoryIcon category={c} size={13} />}
                              </span>
                              <span className="w-full truncate text-[0.7rem] font-medium leading-tight">{c.name}</span>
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
                        "pointer-events-none absolute inset-x-0 bottom-0 h-5 bg-gradient-to-t from-background via-background/85 to-transparent transition-opacity duration-200",
                        catsAtBottom ? "opacity-0" : "opacity-100"
                      )}
                    />
                  </div>
                )}
                {err("categoryId")}
              </div>

              {/* First Occurrence */}
              <div>
                <Label htmlFor="rec-start">First Occurrence <span className="text-destructive">*</span></Label>
                <div className="relative mt-1.5">
                  <CalendarDays size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <Input id="rec-start" type="date" className="pl-9" {...form.register("startDate")} onFocus={keepVisible} />
                </div>
                <p className="mt-1.5 text-[0.68rem] leading-snug text-muted-foreground">
                  Starts from this date; missed periods are not back-filled when resumed after a pause.
                </p>
                {err("startDate")}
              </div>

              {/* Notes (optional) */}
              <div>
                <Label htmlFor="rec-notes">Notes <span className="text-muted-foreground font-normal">(optional)</span></Label>
                <Textarea
                  id="rec-notes"
                  rows={2}
                  placeholder="Any additional details…"
                  className="mt-1.5 resize-none"
                  {...form.register("notes")}
                  onFocus={keepVisible}
                />
                {err("notes")}
              </div>
            </div>
            {/* Body scroll affordance: fades the bottom edge of the scroll
                area so the fold reads as intentional, never as clipped UI. */}
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-background via-background/80 to-transparent transition-opacity duration-200",
                bodyAtBottom ? "opacity-0" : "opacity-100"
              )}
            />
          </div>

          {/* ── Row 3: Footer — always visible, never scrolled away.
              On phones it also clears the home-indicator safe area. ── */}
          <div className="flex items-center justify-end gap-2.5 border-t border-border/70 bg-background px-5 py-4 sm:px-6 max-md:pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saveRecurring.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={saveRecurring.isPending} className="min-w-36 font-semibold">
              {saveRecurring.isPending ? (
                <><Loader2 size={14} className="mr-1.5 animate-spin" /> Saving…</>
              ) : editRecurring ? (
                <><Pencil size={14} className="mr-1.5" /> Save Changes</>
              ) : (
                <><Plus size={14} className="mr-1.5" /> Create Recurring</>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
