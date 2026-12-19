"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useAccounts, useCategories, useSaveRecurring } from "@/lib/hooks";
import { dateKey, localTodayKey, getCurrencySymbol } from "@/lib/format";
import type { Recurring, RecurringType, Frequency } from "@/lib/types";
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
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  Loader2,
  Pencil,
  Plus,
  Repeat,
  Wallet,
} from "lucide-react";

const schema = z
  .object({
    type: z.enum(["EXPENSE", "INCOME", "TRANSFER"]),
    amount: z
      .string()
      .refine((v) => Number(v) > 0, "Amount must be greater than zero")
      .refine((v) => Number(v) <= 999_999_999, "Amount is too large"),
    description: z.string().trim().min(1, "Description is required").max(120),
    categoryId: z.string(),
    accountId: z.string(), // "" = unassigned for EXPENSE/INCOME; required source account for TRANSFER
    toAccountId: z.string(), // required destination account for TRANSFER
    frequency: z.enum(["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]),
    startDate: z.string().min(1, "Select a start date"),
    notes: z.string().max(500).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.type === "TRANSFER") {
      if (!val.accountId) {
        ctx.addIssue({ code: "custom", path: ["accountId"], message: "Select the source account" });
      }
      if (!val.toAccountId) {
        ctx.addIssue({ code: "custom", path: ["toAccountId"], message: "Select the destination account" });
      }
      if (val.accountId && val.toAccountId && val.accountId === val.toAccountId) {
        ctx.addIssue({
          code: "custom",
          path: ["toAccountId"],
          message: "Source and destination must be different accounts",
        });
      }
    } else if (!val.categoryId) {
      ctx.addIssue({ code: "custom", path: ["categoryId"], message: "Select a category" });
    }
  });

type FormValues = z.infer<typeof schema>;

/* Layout contract (same proven pattern as TransactionModal):
 * ┌──────────────────────────────────────────────┐  DialogContent  — flex column,
 * │  HEADER (row 1: auto)                        │  overflow-hidden, p-0, gap-0.
 * │ ──────────────────────────────────────────── │  form is an explicit CSS GRID
 * │  BODY (row 2: minmax(0,1fr))  ← scrolls      │  with rows [auto minmax(0,1fr)
 * │   ├ Expense / Income / Transfer toggle       │  auto]: the middle track is
 * │   ├ Amount · Frequency                       │  hard-clamped to the remaining
 * │   ├ Description                              │  space, so its content can
 * │   ├ Accounts (single or From -> To)          │  never push the footer out or
 * │   ├ Category box (when Expense/Income)       │  paint behind other fields.
 * │   ├ First Occurrence                         │
 * │   └ Notes                                    │
 * ├──────────────────────────────────────────────┤
 * │  FOOTER (row 3: auto) — always visible       │
 * └──────────────────────────────────────────────┘ */
export function RecurringModal({
  open,
  onOpenChange,
  editRecurring,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editRecurring?: Recurring | null;
}) {
  const saveRecurring = useSaveRecurring();
  const fin = useFin();
  const catScrollRef = useRef<HTMLDivElement>(null);
  const [catsAtBottom, setCatsAtBottom] = useState(true);
  const [bodyAtBottom, setBodyAtBottom] = useState(true);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      type: "EXPENSE",
      amount: "",
      description: "",
      categoryId: "",
      accountId: "",
      toAccountId: "",
      frequency: "MONTHLY",
      startDate: localTodayKey(),
      notes: "",
    },
  });

  const type = form.watch("type");
  const categoryId = form.watch("categoryId");
  const accountId = form.watch("accountId");
  const toAccountId = form.watch("toAccountId");
  const amountStr = form.watch("amount");
  const isTransfer = type === "TRANSFER";

  const { data: categories, isLoading: catsLoading } = useCategories(isTransfer ? undefined : type);
  const { data: accountsData, isLoading: accountsLoading } = useAccounts();
  const accounts = useMemo(
    () =>
      (accountsData?.accounts ?? []).filter(
        (a) =>
          a.status === "ACTIVE" ||
          a.id === editRecurring?.accountId ||
          a.id === editRecurring?.toAccountId
      ),
    [accountsData, editRecurring?.accountId, editRecurring?.toAccountId]
  );

  const fromAcc = accounts.find((a) => a.id === accountId);
  const toAcc = accounts.find((a) => a.id === toAccountId);
  const parsedAmount = Number(amountStr || 0);
  const insufficientNow =
    isTransfer &&
    fromAcc &&
    parsedAmount > 0 &&
    parsedAmount > fromAcc.balance &&
    !fromAcc.allowOverdraft;

  const keepVisible = (e: React.FocusEvent<HTMLElement>) => {
    window.setTimeout(() => e.target?.scrollIntoView({ block: "center", behavior: "smooth" }), 200);
  };

  useEffect(() => {
    if (open) {
      const t = (editRecurring?.type ?? "EXPENSE") as RecurringType;
      form.reset({
        type: t,
        amount: editRecurring ? String(editRecurring.amount) : "",
        description: editRecurring?.description ?? "",
        categoryId: editRecurring?.categoryId ?? "",
        accountId: editRecurring?.accountId ?? "",
        toAccountId: editRecurring?.toAccountId ?? "",
        frequency: (editRecurring?.frequency ?? "MONTHLY") as Frequency,
        startDate: editRecurring ? dateKey(editRecurring.startDate) : localTodayKey(),
        notes: editRecurring?.notes ?? "",
      });
    }
  }, [open, editRecurring, form]);

  // Keep category selection matching the active transaction type.
  useEffect(() => {
    if (!open) return;
    const sub = form.watch((_, info) => {
      if (info.name === "type") {
        const nextType = form.getValues("type");
        if (nextType === "TRANSFER") {
          form.setValue("categoryId", "");
        } else {
          const current = form.getValues("categoryId");
          const belongs = (categories ?? []).some((c) => c.id === current && c.type === nextType);
          if (current && !belongs) form.setValue("categoryId", "");
        }
      }
    });
    return () => sub.unsubscribe();
  }, [open, form, categories]);

  useEffect(() => {
    const el = catScrollRef.current;
    if (!el) return;
    setCatsAtBottom(el.scrollHeight - el.clientHeight <= 8);
  }, [open, categories, type]);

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
        categoryId: values.type === "TRANSFER" ? null : values.categoryId,
        accountId: values.accountId || null,
        toAccountId: values.type === "TRANSFER" ? values.toAccountId : null,
        frequency: values.frequency,
        startDate: values.startDate,
        notes: values.notes || null,
      });
      toast.success(
        editRecurring
          ? `Recurring ${values.type === "TRANSFER" ? "transfer" : "transaction"} updated.`
          : values.type === "TRANSFER"
            ? `Recurring ${values.frequency.toLowerCase()} transfer created. It moves money automatically on schedule without counting as income or expense.`
            : `Recurring ${values.frequency.toLowerCase()} transaction created. It will post automatically when due.`
      );
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the recurring rule.");
    }
  };

  const err = (name: keyof FormValues) => {
    const e = form.formState.errors[name];
    return e?.message ? <p className="mt-1.5 text-xs text-destructive">{e.message}</p> : null;
  };

  const cats = (categories ?? []).filter((c) => c.type === type);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:w-[540px] sm:max-w-[540px] max-h-[92dvh] sm:max-h-[90vh] lg:max-h-[85vh]">
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          noValidate
          className="grid min-h-0 flex-1 grid-rows-[auto_minmax(0,1fr)_auto]"
        >
          {/* ── Row 1: Header ── */}
          <DialogHeader className="border-b border-border/70 px-5 pt-5 pb-4 sm:px-6 sm:pt-6">
            <DialogTitle className="flex items-center gap-2.5 pr-8 text-lg">
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border",
                  type === "INCOME"
                    ? "bg-income/12 text-income border-income/25"
                    : isTransfer
                      ? "bg-primary/12 text-primary border-primary/25"
                      : "bg-expense/12 text-expense border-expense/25"
                )}
              >
                {isTransfer ? <ArrowLeftRight size={17} /> : <Repeat size={17} />}
              </span>
              {editRecurring
                ? isTransfer
                  ? "Edit Recurring Transfer"
                  : "Edit Recurring Transaction"
                : "New Recurring"}
            </DialogTitle>
            <DialogDescription className="mt-1.5 text-xs leading-relaxed">
              {isTransfer
                ? "Automate transfers between your own accounts (e.g. Salary → Savings). Transfers are internal and never count as income or expenses."
                : "Salary, rent, bills, subscriptions — FINORA posts them automatically on schedule, exactly once per period."}
            </DialogDescription>
          </DialogHeader>

          {/* ── Row 2: Body ── */}
          <div className="relative min-h-0">
            <div
              className="h-full space-y-5 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6"
              onScroll={(e) => {
                const el = e.currentTarget;
                setBodyAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight <= 8);
              }}
            >
              {/* Expense / Income / Transfer selection */}
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Recurring type">
                {(["EXPENSE", "INCOME", "TRANSFER"] as const).map((t) => {
                  const active = type === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => form.setValue("type", t, { shouldValidate: false })}
                      className={cn(
                        "flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-3 text-xs sm:text-sm font-semibold transition-all",
                        t === "INCOME"
                          ? active
                            ? "border-income/60 bg-income/12 text-income shadow-md shadow-income/10"
                            : "border-border text-muted-foreground hover:border-income/40 hover:text-income"
                          : t === "TRANSFER"
                            ? active
                              ? "border-primary/60 bg-primary/12 text-primary shadow-md shadow-primary/10"
                              : "border-border text-muted-foreground hover:border-primary/40 hover:text-primary"
                            : active
                              ? "border-expense/60 bg-expense/12 text-expense shadow-md shadow-expense/10"
                              : "border-border text-muted-foreground hover:border-expense/40 hover:text-expense"
                      )}
                    >
                      {t === "INCOME" ? (
                        <ArrowDownLeft size={15} />
                      ) : t === "TRANSFER" ? (
                        <ArrowLeftRight size={15} />
                      ) : (
                        <ArrowUpRight size={15} />
                      )}
                      {t === "INCOME" ? "Income" : t === "TRANSFER" ? "Transfer" : "Expense"}
                    </button>
                  );
                })}
              </div>

              {/* Amount + Frequency */}
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <Label htmlFor="rec-amount">
                    Amount <span className="text-destructive">*</span>
                  </Label>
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
                  <Label htmlFor="rec-freq">
                    Frequency <span className="text-destructive">*</span>
                  </Label>
                  <Select value={form.watch("frequency")} onValueChange={(v) => form.setValue("frequency", v as Frequency)}>
                    <SelectTrigger id="rec-freq" className="mt-1.5 h-11 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(FREQUENCY_LABELS).map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Description */}
              <div>
                <Label htmlFor="rec-desc">
                  Description <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="rec-desc"
                  placeholder={
                    type === "INCOME"
                      ? "e.g. Monthly salary"
                      : isTransfer
                        ? "e.g. Monthly savings transfer"
                        : "e.g. Monthly house rent"
                  }
                  className="mt-1.5"
                  {...form.register("description")}
                  onFocus={keepVisible}
                />
                {err("description")}
              </div>

              {/* Accounts: From -> To when TRANSFER; optional Account when INCOME/EXPENSE */}
              {isTransfer ? (
                <div className="space-y-3">
                  {accountsLoading ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Skeleton className="h-11 w-full" />
                      <Skeleton className="h-11 w-full" />
                    </div>
                  ) : accounts.length < 2 ? (
                    <p className="rounded-lg border border-dashed border-border/70 bg-muted/20 px-3 py-2.5 text-xs text-muted-foreground">
                      You need at least 2 active accounts to schedule an account-to-account transfer. Create accounts in Savings → Accounts.
                    </p>
                  ) : (
                    <>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="min-w-0">
                          <Label htmlFor="rec-from-account">
                            From Account <span className="text-destructive">*</span>
                          </Label>
                          <Select
                            value={accountId}
                            onValueChange={(v) => {
                              form.setValue("accountId", v, { shouldValidate: true });
                              if (v === toAccountId) {
                                form.setValue("toAccountId", "", { shouldValidate: false });
                              }
                            }}
                          >
                            <SelectTrigger
                              id="rec-from-account"
                              className="mt-1.5 h-11 w-full [&>[data-slot=select-value]]:min-w-0 [&>[data-slot=select-value]]:flex-1"
                            >
                              <SelectValue placeholder="Source account">
                                {fromAcc ? (
                                  <span className="flex w-full min-w-0 items-center gap-1.5">
                                    <Wallet
                                      size={12}
                                      className={cn("shrink-0", fromAcc.isSavings ? "text-savings" : "text-muted-foreground")}
                                    />
                                    <span className="min-w-0 flex-1 truncate text-left">{fromAcc.name}</span>
                                    <span className="shrink-0 text-xs text-muted-foreground finora-numeric">
                                      {fin.money(fromAcc.balance, { compact: true, decimals: 0 })}
                                    </span>
                                  </span>
                                ) : null}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {accounts.map((a) => (
                                <SelectItem
                                  key={a.id}
                                  value={a.id}
                                  disabled={a.status !== "ACTIVE" && a.id !== editRecurring?.accountId}
                                >
                                  <span className="flex items-center gap-2">
                                    <Wallet size={12} className={a.isSavings ? "text-savings" : "text-muted-foreground"} />
                                    <span className="truncate">
                                      {a.name}
                                      {a.status !== "ACTIVE" ? " (inactive)" : ""}
                                    </span>
                                    <span className="ml-auto text-muted-foreground finora-numeric">
                                      {fin.money(a.balance, { compact: true })}
                                    </span>
                                  </span>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {err("accountId")}
                        </div>

                        <div className="min-w-0">
                          <Label htmlFor="rec-to-account">
                            To Account <span className="text-destructive">*</span>
                          </Label>
                          <Select
                            value={toAccountId}
                            onValueChange={(v) => form.setValue("toAccountId", v, { shouldValidate: true })}
                          >
                            <SelectTrigger
                              id="rec-to-account"
                              className="mt-1.5 h-11 w-full [&>[data-slot=select-value]]:min-w-0 [&>[data-slot=select-value]]:flex-1"
                            >
                              <SelectValue placeholder="Destination account">
                                {toAcc ? (
                                  <span className="flex w-full min-w-0 items-center gap-1.5">
                                    <Wallet
                                      size={12}
                                      className={cn("shrink-0", toAcc.isSavings ? "text-savings" : "text-muted-foreground")}
                                    />
                                    <span className="min-w-0 flex-1 truncate text-left">{toAcc.name}</span>
                                    <span className="shrink-0 text-xs text-muted-foreground finora-numeric">
                                      {fin.money(toAcc.balance, { compact: true, decimals: 0 })}
                                    </span>
                                  </span>
                                ) : null}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent>
                              {accounts
                                .filter((a) => a.id !== accountId)
                                .map((a) => (
                                  <SelectItem
                                    key={a.id}
                                    value={a.id}
                                    disabled={a.status !== "ACTIVE" && a.id !== editRecurring?.toAccountId}
                                  >
                                    <span className="flex items-center gap-2">
                                      <Wallet size={12} className={a.isSavings ? "text-savings" : "text-muted-foreground"} />
                                      <span className="truncate">
                                        {a.name}
                                        {a.status !== "ACTIVE" ? " (inactive)" : ""}
                                      </span>
                                      <span className="ml-auto text-muted-foreground finora-numeric">
                                        {fin.money(a.balance, { compact: true })}
                                      </span>
                                    </span>
                                  </SelectItem>
                                ))}
                            </SelectContent>
                          </Select>
                          {err("toAccountId")}
                        </div>
                      </div>

                      {fromAcc && toAcc && (
                        <div
                          className={cn(
                            "rounded-xl border px-3 py-2.5 text-xs",
                            insufficientNow
                              ? "border-savings/40 bg-savings/10 text-savings"
                              : "border-border/70 bg-muted/20 text-muted-foreground"
                          )}
                        >
                          <div className="flex items-center justify-center gap-2 font-medium text-foreground">
                            <span className="truncate">{fromAcc.name}</span>
                            <ArrowRight size={13} className="shrink-0 text-primary" aria-hidden="true" />
                            <span className="truncate">{toAcc.name}</span>
                          </div>
                          {parsedAmount > 0 && (
                            <p className="mt-1 text-center text-[0.7rem] leading-snug">
                              {insufficientNow
                                ? `Current balance in ${fromAcc.name} is ${fin.money(fromAcc.balance)}. Make sure it is funded before each run.`
                                : `${fin.money(parsedAmount)} moves automatically each ${form.watch("frequency").toLowerCase()} cycle — total wealth unchanged.`}
                            </p>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <>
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
                        <Select
                          value={accountId || "none"}
                          onValueChange={(v) => form.setValue("accountId", v === "none" ? "" : v)}
                        >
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
                                    {a.name}
                                    {a.status !== "ACTIVE" ? " (inactive)" : ""}
                                  </span>
                                  <span className="ml-auto text-muted-foreground finora-numeric">
                                    {fin.money(a.balance, { compact: true })}
                                  </span>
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

                  {/* Category — only for INCOME / EXPENSE */}
                  <div>
                    <Label>
                      {type === "INCOME" ? "Income Source" : "Category"} <span className="text-destructive">*</span>
                    </Label>
                    {catsLoading ? (
                      <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                        {[0, 1, 2, 3, 4, 5].map((i) => (
                          <Skeleton key={i} className="h-14 rounded-lg" />
                        ))}
                      </div>
                    ) : cats.length === 0 ? (
                      <p className="mt-2 text-xs text-muted-foreground">
                        No categories yet — create one from the Categories manager first.
                      </p>
                    ) : (
                      <div className="relative mt-2 overflow-hidden rounded-xl border border-border bg-muted/20">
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
                </>
              )}

              {/* First Occurrence */}
              <div>
                <Label htmlFor="rec-start">
                  First Occurrence <span className="text-destructive">*</span>
                </Label>
                <div className="relative mt-1.5">
                  <CalendarDays
                    size={15}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none"
                  />
                  <Input
                    id="rec-start"
                    type="date"
                    className="pl-9"
                    {...form.register("startDate")}
                    onFocus={keepVisible}
                  />
                </div>
                <p className="mt-1.5 text-[0.68rem] leading-snug text-muted-foreground">
                  Starts from this date; missed periods are not back-filled when resumed after a pause.
                </p>
                {err("startDate")}
              </div>

              {/* Notes (optional) */}
              <div>
                <Label htmlFor="rec-notes">
                  Notes <span className="text-muted-foreground font-normal">(optional)</span>
                </Label>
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
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-background via-background/80 to-transparent transition-opacity duration-200",
                bodyAtBottom ? "opacity-0" : "opacity-100"
              )}
            />
          </div>

          {/* ── Row 3: Footer ── */}
          <div className="flex items-center justify-end gap-2.5 border-t border-border/70 bg-background px-5 py-4 sm:px-6 max-md:pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={saveRecurring.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={saveRecurring.isPending} className="min-w-36 font-semibold">
              {saveRecurring.isPending ? (
                <>
                  <Loader2 size={14} className="mr-1.5 animate-spin" /> Saving…
                </>
              ) : editRecurring ? (
                <>
                  <Pencil size={14} className="mr-1.5" /> Save Changes
                </>
              ) : (
                <>
                  <Plus size={14} className="mr-1.5" /> {isTransfer ? "Create Transfer" : "Create Recurring"}
                </>
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
