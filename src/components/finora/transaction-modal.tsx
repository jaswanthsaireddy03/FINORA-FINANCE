"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useAccounts, useCategories, useSaveTransaction } from "@/lib/hooks";
import { useFinoraStore } from "@/lib/store";
import { QueuedOfflineError } from "@/lib/api";
import { dateKey, localTodayKey, getCurrencySymbol } from "@/lib/format";
import { CategoryIcon, useFin } from "@/components/finora/shared";
import { CategoryManagerModal } from "@/components/finora/category-manager-modal";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, Check, FileText, Loader2, Pencil, Plus, Settings2, Wallet } from "lucide-react";

const schema = z.object({
  type: z.enum(["EXPENSE", "INCOME"]),
  amount: z
    .string()
    .min(1, "Enter an amount")
    .refine((v) => Number(v) > 0, "Amount must be greater than zero")
    .refine((v) => Number(v) <= 999_999_999, "Amount is too large")
    .refine((v) => Number.isFinite(Number(v)) && /^\d+(\.\d{1,2})?$/.test(v.replace(/,/g, "")), "Enter a valid amount (up to 2 decimals)"),
  categoryId: z.string().min(1, "Select a category"),
  accountId: z.string(), // "" = unassigned (no tracked account)
  date: z.string().min(1, "Select a date"),
  description: z.string().trim().min(1, "Description is required").max(120, "Keep it under 120 characters"),
  notes: z.string().max(500, "Keep notes under 500 characters").optional(),
});

type FormValues = z.infer<typeof schema>;

/* Layout contract (see repo docs / modal spec):
 * ┌──────────────────────────────────────────────┐  DialogContent  — flex column,
 * │  HEADER (row 1: auto)                        │  overflow-hidden, p-0, gap-0.
 * │ ──────────────────────────────────────────── │  form is an explicit CSS GRID
 * │  BODY (row 2: minmax(0,1fr))  ← scrolls      │  with rows [auto minmax(0,1fr)
 * │   ├ Expense/Income toggle                    │  auto]: the middle track is
 * │   ├ Amount                                   │  hard-clamped to the remaining
 * │   ├ Category box ─ grid scroll ≤ 190px       │  space, so its content can
 * │   ├ Date                                     │  never push the footer out or
 * │   ├ Description                              │  paint behind other fields.
 * │   └ Notes                                    │  The category grid has its own
 * ├──────────────────────────────────────────────┤  max-height + overflow on the
 * │  FOOTER (row 3: auto) — always visible       │  SAME element → independent
 * └──────────────────────────────────────────────┘  scrolling, no overlap.     */
export function TransactionModal() {
  const { open, editTx, defaultType, prefill: txModalPrefill } = useFinoraStore((s) => s.txModal);
  const closeTxModal = useFinoraStore((s) => s.closeTxModal);
  const [manageOpen, setManageOpen] = useState(false);
  const saveTx = useSaveTransaction();
  const fin = useFin();
  // Scroll affordances: soft fades hinting more content below the fold of
  // (a) the category grid's own scroll area and (b) the form body scroll area.
  const [catScrollEl, setCatScrollEl] = useState<HTMLDivElement | null>(null);
  const [bodyScrollEl, setBodyScrollEl] = useState<HTMLDivElement | null>(null);
  const [catsAtBottom, setCatsAtBottom] = useState(true);
  const [bodyAtBottom, setBodyAtBottom] = useState(true);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { type: "EXPENSE", amount: "", categoryId: "", accountId: "", date: localTodayKey(), description: "", notes: "" },
  });

  const type = form.watch("type");
  const categoryId = form.watch("categoryId");
  const accountId = form.watch("accountId");
  const amountStr = form.watch("amount");
  const { data: categories, isLoading: catsLoading } = useCategories(type);
  const { data: accountsData, isLoading: accountsLoading } = useAccounts();
  const accounts = useMemo(() => (accountsData?.accounts ?? []).filter((a) => a.status === "ACTIVE"), [accountsData]);
  const selectedAccount = useMemo(() => accounts.find((a) => a.id === accountId) ?? null, [accounts, accountId]);

  // ── Module 3: savings-account expense warning state ──
  // The warning appears whenever the account is savings-marked; an explicit
  // Confirm step is required. Blocked entirely when the amount exceeds the
  // available balance (unless the account allows overdraft).
  const [confirmedSavings, setConfirmedSavings] = useState(false);
  const amount = Number(amountStr || 0) || 0;
  const savingsSource = Boolean(selectedAccount?.isSavings);
  const isSavingsSpend = savingsSource && type === "EXPENSE" && amount > 0;
  // SAVINGS-SOURCE RULE: an expense sourced from a savings-marked account
  // CREDITS the account (savings grows by the amount), so the projection adds
  // instead of subtracts and the amount can never exceed the balance.
  const projectedBalance = selectedAccount
    ? type === "EXPENSE" && savingsSource
      ? selectedAccount.balance + amount
      : selectedAccount.balance - amount
    : null;
  const exceedsBalance = Boolean(selectedAccount) && type === "EXPENSE" && !savingsSource && amount > selectedAccount!.balance && !selectedAccount!.allowOverdraft;
  const belowMin =
    selectedAccount && type === "EXPENSE" && selectedAccount.minBalance != null && amount > 0 &&
    projectedBalance != null && projectedBalance < selectedAccount.minBalance && !exceedsBalance;
  const needsConfirm = isSavingsSpend && !confirmedSavings;

  // Reset the confirmation whenever the account / amount / type changes so a
  // stale "confirmed" state can never silently apply to a different expense.
  useEffect(() => {
    setConfirmedSavings(false);
  }, [accountId, amountStr, type]);

  // Keep the focused field visible above the mobile keyboard: the modal body is
  // the only scroll container, so a short delayed scrollIntoView keeps the
  // active input in view (the footer is grid-pinned and never scrolls away).
  const keepVisible = (e: React.FocusEvent<HTMLElement>) => {
    window.setTimeout(() => e.target?.scrollIntoView({ block: "center", behavior: "smooth" }), 200);
  };

  // Reset the form whenever the modal opens (create vs edit).
  useEffect(() => {
    if (open) {
      form.reset({
        type: editTx?.type ?? defaultType,
        amount: editTx ? String(editTx.amount) : txModalPrefill?.amount != null ? String(txModalPrefill.amount) : "",
        categoryId: editTx?.categoryId ?? "",
        accountId: editTx?.accountId ?? "",
        date: editTx ? dateKey(editTx.date) : localTodayKey(),
        description: editTx?.description ?? txModalPrefill?.description ?? "",
        notes: editTx?.notes ?? "",
      });
      setConfirmedSavings(false);
    }
  }, [open, editTx, defaultType, txModalPrefill, form]);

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
    if (!catScrollEl) return;
    setCatsAtBottom(catScrollEl.scrollHeight - catScrollEl.clientHeight <= 8);
  }, [open, cats, type, catScrollEl]);

  // When the modal opens, the body always starts at the top (fresh mount),
  // so the bottom fade only shows once there is content below the fold.
  useEffect(() => {
    if (open) setBodyAtBottom(false);
  }, [open]);

  // Keep native touch scrolling inside the Category box and modal body from
  // being cancelled by Radix Dialog's document-level react-remove-scroll listener.
  // Using callback-ref state guarantees attachment even when DialogPortal mounts async.
  useEffect(() => {
    if (!catScrollEl) return;
    const stopIfScrollable = (e: TouchEvent) => {
      if (catScrollEl.scrollHeight > catScrollEl.clientHeight) e.stopPropagation();
    };
    catScrollEl.addEventListener("touchstart", stopIfScrollable, { passive: true });
    catScrollEl.addEventListener("touchmove", stopIfScrollable, { passive: true });
    return () => {
      catScrollEl.removeEventListener("touchstart", stopIfScrollable);
      catScrollEl.removeEventListener("touchmove", stopIfScrollable);
    };
  }, [catScrollEl]);

  useEffect(() => {
    if (!bodyScrollEl) return;
    const stopIfScrollable = (e: TouchEvent) => {
      if (bodyScrollEl.scrollHeight > bodyScrollEl.clientHeight) e.stopPropagation();
    };
    bodyScrollEl.addEventListener("touchstart", stopIfScrollable, { passive: true });
    bodyScrollEl.addEventListener("touchmove", stopIfScrollable, { passive: true });
    return () => {
      bodyScrollEl.removeEventListener("touchstart", stopIfScrollable);
      bodyScrollEl.removeEventListener("touchmove", stopIfScrollable);
    };
  }, [bodyScrollEl]);

  const onSubmit = async (values: FormValues) => {
    if (needsConfirm || saveTx.isPending) return; // safety: prevent double-submit or unconfirmed savings expense
    try {
      await saveTx.mutateAsync({
        id: editTx?.id,
        type: values.type,
        amount: Number(values.amount.replace(/,/g, "")),
        description: values.description,
        notes: values.notes || undefined,
        date: values.date,
        categoryId: values.categoryId,
        accountId: values.accountId || null,
      });
      toast.success(
        isEdit
          ? `Transaction updated — all balances recalculated.`
          : `${values.type === "INCOME" ? "Income" : "Expense"} of ${fin.money(Number(values.amount))} recorded${selectedAccount ? ` through ${selectedAccount.name}` : ""}.`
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
        {/* Shell: flex column with overflow-hidden so no child can ever paint
            outside the modal. On phones (<768px) the base Dialog renders this
            as an edge-to-edge bottom sheet; sm+ keeps the centered 520px dialog. */}
        <DialogContent
          className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:w-[520px] sm:max-w-[520px] max-h-[92dvh] sm:max-h-[90vh] lg:max-h-[85vh]"
        >
          <form
            onSubmit={form.handleSubmit(onSubmit)}
            noValidate
            className="flex min-h-0 flex-1 flex-col"
          >
            {/* ── Row 1: Header — always visible, never scrolls away ── */}
            <DialogHeader className="shrink-0 border-b border-border/70 px-4 pt-3.5 pb-3 text-left sm:px-6 sm:pt-5 sm:pb-4">
              <DialogTitle className="flex items-center gap-2.5 pr-8 text-base sm:text-lg">
                <span className={cn(
                  "flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl border",
                  type === "INCOME" ? "bg-income/12 text-income border-income/25" : "bg-expense/12 text-expense border-expense/25"
                )}>
                  {type === "INCOME" ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                </span>
                {isEdit ? "Edit Transaction" : "Add Transaction"}
              </DialogTitle>
              <DialogDescription className="mt-0.5 text-[0.72rem] leading-snug sm:mt-1 sm:text-xs">
                {type === "INCOME"
                  ? "Record money received. Income sources are kept separate from expense categories."
                  : "Record money spent. Expense categories are kept separate from income sources."}
              </DialogDescription>
            </DialogHeader>

            {/* ── Row 2: Form body — the ONLY vertically scrolling area ── */}
            <div className="relative flex min-h-0 flex-1 flex-col">
              <div
                ref={setBodyScrollEl}
                className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-y-contain touch-pan-y [-webkit-overflow-scrolling:touch] px-4 py-3.5 sm:space-y-5 sm:px-6 sm:py-5"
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
                          "flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all sm:px-4 sm:py-3 sm:text-sm",
                          t === "INCOME"
                            ? active
                              ? "border-income/60 bg-income/12 text-income shadow-md shadow-income/10"
                              : "border-border text-muted-foreground hover:border-income/40 hover:text-income"
                            : active
                              ? "border-expense/60 bg-expense/12 text-expense shadow-md shadow-expense/10"
                              : "border-border text-muted-foreground hover:border-expense/40 hover:text-expense"
                        )}
                      >
                        {t === "INCOME" ? <ArrowDownLeft size={15} /> : <ArrowUpRight size={15} />}
                        {t === "INCOME" ? "Income" : "Expense"}
                      </button>
                    );
                  })}
                </div>

                {/* Amount & Date side-by-side */}
                <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                  <div>
                    <Label htmlFor="tx-amount" className="text-xs sm:text-sm">Amount <span className="text-destructive">*</span></Label>
                    <div className="relative mt-1 sm:mt-1.5">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-semibold pointer-events-none">
                        {getCurrencySymbol(fin.currency)}
                      </span>
                      <Input
                        id="tx-amount"
                        inputMode="decimal"
                        placeholder="0.00"
                        autoComplete="off"
                        className="h-10 pl-7 pr-10 text-base font-semibold finora-numeric sm:h-11 sm:pl-8 sm:pr-12 sm:text-lg"
                        {...form.register("amount")}
                        onFocus={keepVisible}
                      />
                      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[0.6rem] text-muted-foreground uppercase tracking-wider sm:right-3 sm:text-[0.65rem]">
                        {fin.currency}
                      </span>
                    </div>
                    {err("amount")}
                  </div>
                  <div>
                    <Label htmlFor="tx-date" className="text-xs sm:text-sm">Date <span className="text-destructive">*</span></Label>
                    <Input
                      id="tx-date"
                      type="date"
                      className="mt-1 h-10 sm:mt-1.5 sm:h-11"
                      {...form.register("date")}
                      onFocus={keepVisible}
                    />
                    {err("date")}
                  </div>
                </div>

                {/* Account (Module 3: expense source / income destination) */}
                <div>
                  <Label htmlFor="tx-account" className="text-xs sm:text-sm">
                    Account <span className="text-muted-foreground font-normal">(optional)</span>
                  </Label>
                  {accountsLoading ? (
                    <Skeleton className="mt-1 h-10 w-full sm:mt-1.5" />
                  ) : accounts.length === 0 ? (
                    <p className="mt-1 rounded-lg border border-dashed border-border/70 bg-muted/20 px-3 py-2 text-xs text-muted-foreground sm:mt-1.5">
                      No tracked accounts yet — the transaction stays unassigned. Create accounts in Savings → Accounts.
                    </p>
                  ) : (
                    <Select value={accountId || "none"} onValueChange={(v) => form.setValue("accountId", v === "none" ? "" : v)}>
                      <SelectTrigger id="tx-account" className="mt-1 w-full sm:mt-1.5">
                        <SelectValue placeholder="No tracked account" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No tracked account</SelectItem>
                        {accounts.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            <span className="flex items-center gap-2">
                              <Wallet size={12} className={a.isSavings ? "text-savings" : "text-muted-foreground"} />
                              <span className="truncate">{a.name}</span>
                              <span className="ml-auto text-muted-foreground finora-numeric">{fin.money(a.balance, { compact: true })}</span>
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>

                {/* ── Module 3: savings-account expense warning ── */}
                {selectedAccount && type === "EXPENSE" && amount > 0 && (
                  <div
                    role="alert"
                    className={cn(
                      "rounded-xl border p-4",
                      exceedsBalance
                        ? "border-destructive/40 bg-destructive/10"
                        : confirmedSavings
                          ? "border-savings/40 bg-savings/10"
                          : isSavingsSpend
                            ? "border-savings/50 bg-savings/10"
                            : "border-border/70 bg-muted/25"
                    )}
                  >
                    {isSavingsSpend && !confirmedSavings && !exceedsBalance && (
                      <p className="flex items-start gap-2 text-sm font-semibold text-savings">
                        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                        You are spending directly from your {selectedAccount.name}
                      </p>
                    )}
                    {confirmedSavings && (
                      <p className="flex items-start gap-2 text-sm font-semibold text-savings">
                        <Check size={16} className="mt-0.5 shrink-0" />
                        Confirmed — this expense will be deducted from {selectedAccount.name}.
                      </p>
                    )}
                    {exceedsBalance && (
                      <p className="flex items-start gap-2 text-sm font-semibold text-destructive">
                        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                        This expense exceeds the available balance in {selectedAccount.name}
                      </p>
                    )}
                    {!isSavingsSpend && !exceedsBalance && belowMin && (
                      <p className="flex items-start gap-2 text-sm font-semibold text-savings">
                        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                        Heads-up: this takes {selectedAccount.name} below its minimum balance
                      </p>
                    )}

                    <div className="mt-2.5 space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">Current account balance</span>
                        <span className="font-semibold finora-numeric">{fin.money(selectedAccount.balance)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">This expense</span>
                        <span className="font-semibold finora-numeric text-expense">−{fin.money(amount)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-1.5">
                        <span className="text-muted-foreground">Remaining account balance</span>
                        <span className={cn("font-bold finora-numeric", (projectedBalance ?? 0) < 0 ? "text-destructive" : "text-foreground")}>
                          {fin.money(projectedBalance ?? 0)}
                        </span>
                      </div>
                    </div>

                    {exceedsBalance && (
                      <p className="mt-2 text-xs leading-relaxed text-destructive">
                        Only {fin.money(selectedAccount.balance)} available. Reduce the amount, pick another account, or enable overdraft on the account (Savings → Accounts).
                      </p>
                    )}
                    {belowMin && selectedAccount.minBalance != null && (
                      <p className="mt-2 text-xs leading-relaxed text-savings">
                        The balance would fall below the {fin.money(selectedAccount.minBalance)} minimum you set. You'll also get a low-balance notification.
                      </p>
                    )}
                    {isSavingsSpend && !confirmedSavings && !exceedsBalance && (
                      <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                        Spending from savings reduces your total savings and appears in savings analytics. Press <span className="font-semibold text-foreground">Confirm Expense</span> below to continue, or Cancel.
                      </p>
                    )}
                  </div>
                )}

                {/* Category — compact grid in its own hard-clamped scroll box */}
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
                      {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-14 rounded-lg" />)}
                    </div>
                  ) : cats.length === 0 ? (
                    <p className="mt-2 text-xs text-muted-foreground">No categories yet — create one first.</p>
                  ) : (
                    <div className="relative mt-2 overflow-hidden rounded-xl border border-border bg-muted/20">
                      {/* max-height + overflow-y on the SAME element: hard clamp
                        sized to exactly FULL card rows (mobile 2 rows = 130px,
                        desktop 3 rows = 192px), so the grid always cuts at a
                        row boundary — never mid-card — and extra categories
                        scroll INSIDE this box. It can never grow into the
                        Date/Description/Notes sections below. */}
                      <div
                        ref={setCatScrollEl}
                        className="max-h-[132px] overflow-y-auto overscroll-y-contain touch-pan-y [-webkit-overflow-scrolling:touch] p-1.5 sm:max-h-[192px]"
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
                                  "flex h-9 items-center gap-2 rounded-lg border px-2 text-left transition-all sm:h-14 sm:flex-col sm:justify-center sm:gap-1 sm:px-1.5 sm:py-1 sm:text-center",
                                  active
                                    ? "border-primary bg-primary/12 text-foreground shadow-sm"
                                    : "border-transparent bg-background/60 text-muted-foreground hover:border-primary/40 hover:bg-primary/5 hover:text-foreground sm:bg-transparent"
                                )}
                              >
                                <span
                                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md"
                                  style={{ backgroundColor: `${c.color ?? "#64748b"}1f`, color: c.color ?? "#64748b" }}
                                >
                                  {active ? <Check size={12} /> : <CategoryIcon category={c} size={12} />}
                                </span>
                                <span className="min-w-0 flex-1 truncate text-xs font-medium sm:w-full sm:flex-none sm:text-[0.7rem] sm:leading-tight">{c.name}</span>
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

                {/* Description */}
                <div>
                  <Label htmlFor="tx-desc" className="text-xs sm:text-sm">Description <span className="text-destructive">*</span></Label>
                  <div className="relative mt-1 sm:mt-1.5">
                    <FileText size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                    <Input id="tx-desc" placeholder={type === "INCOME" ? "e.g. October salary" : "e.g. Weekly groceries"} className="pl-9"
                      {...form.register("description")} onFocus={keepVisible} />
                  </div>
                  {err("description")}
                </div>

                {/* Notes (optional) */}
                <div>
                  <Label htmlFor="tx-notes" className="text-xs sm:text-sm">Notes <span className="text-muted-foreground font-normal">(optional)</span></Label>
                  <Input id="tx-notes" placeholder="Any additional details…" className="mt-1 h-9 sm:mt-1.5" {...form.register("notes")} onFocus={keepVisible} />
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

            {/* ── Row 3: Footer — always visible, never scrolled away. ── */}
            <div className="grid shrink-0 grid-cols-2 gap-2.5 border-t border-border/70 bg-background px-4 py-3.5 sm:flex sm:items-center sm:justify-end sm:px-6 sm:py-4 max-md:pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
              <Button
                type="button"
                variant="ghost"
                onClick={closeTxModal}
                disabled={saveTx.isPending}
                className="w-full max-sm:border max-sm:border-border/70 max-sm:bg-muted/30 sm:w-auto"
              >
                Cancel
              </Button>
              {needsConfirm ? (
                <Button
                  type="button"
                  onClick={() => setConfirmedSavings(true)}
                  disabled={saveTx.isPending || exceedsBalance}
                  className="w-full border-savings/60 bg-savings/15 font-semibold text-savings hover:bg-savings/25 sm:w-auto sm:min-w-36"
                >
                  <AlertTriangle size={14} className="mr-1.5" /> Confirm Expense
                </Button>
              ) : (
                <Button type="submit" disabled={saveTx.isPending || exceedsBalance} className="w-full font-semibold sm:w-auto sm:min-w-36">
                  {saveTx.isPending ? (
                    <><Loader2 size={14} className="mr-1.5 animate-spin" /> Saving…</>
                  ) : isEdit ? (
                    <><Pencil size={14} className="mr-1.5" /> Save Changes</>
                  ) : (
                    <><Plus size={14} className="mr-1.5" /> Save Transaction</>
                  )}
                </Button>
              )}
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
