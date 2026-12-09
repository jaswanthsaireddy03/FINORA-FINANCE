"use client";

import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useAccounts, useSaveSavingsEntry } from "@/lib/hooks";
import type { SavingsEntry } from "@/lib/types";
import { ModalShell } from "@/components/finora/modal-shell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useFin } from "@/components/finora/shared";
import { dateKey, localTodayKey, getCurrencySymbol } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ArrowDownLeft, ArrowUpRight, CalendarDays, Pencil, Plus } from "lucide-react";

const EXTERNAL = "__external__";

const schema = z.object({
  type: z.enum(["DEPOSIT", "WITHDRAWAL"]),
  amount: z.string().refine((v) => Number(v) > 0, "Amount must be greater than zero").refine((v) => Number(v) <= 999_999_999, "Amount is too large"),
  date: z.string().min(1, "Select a date"),
  accountId: z.string().min(1, "Select a savings account"),
  description: z.string().trim().min(1, "Description is required").max(120),
  notes: z.string().max(500).optional(),
  counterId: z.string(), // EXTERNAL or an account id
});

type FormValues = z.infer<typeof schema>;

export function SavingsEntryModal({
  open,
  onOpenChange,
  editEntry,
  defaultType = "DEPOSIT",
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editEntry?: SavingsEntry | null;
  defaultType?: "DEPOSIT" | "WITHDRAWAL";
}) {
  const saveEntry = useSaveSavingsEntry();
  const fin = useFin();
  const { data: accountsData, isLoading: accountsLoading } = useAccounts();

  const accounts = useMemo(() => (accountsData?.accounts ?? []).filter((a) => a.status === "ACTIVE"), [accountsData]);
  const savingsAccounts = useMemo(() => accounts.filter((a) => a.isSavings), [accounts]);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { type: "DEPOSIT", amount: "", date: localTodayKey(), accountId: "", description: "", notes: "", counterId: EXTERNAL },
  });

  const entryType = form.watch("type");
  const accountId = form.watch("accountId");
  const counterId = form.watch("counterId");
  const amountStr = form.watch("amount");
  const selectedAccount = accounts.find((a) => a.id === accountId);
  const counterAccount = accounts.find((a) => a.id === counterId);

  const counterOptions = useMemo(
    () => accounts.filter((a) => a.id !== accountId && (entryType === "WITHDRAWAL" || !a.isSavings || a.id === accountId)),
    [accounts, accountId, entryType]
  );

  useEffect(() => {
    if (open) {
      form.reset({
        type: (editEntry?.type ?? defaultType) as "DEPOSIT" | "WITHDRAWAL",
        amount: editEntry ? String(editEntry.amount) : "",
        date: editEntry ? dateKey(editEntry.date) : localTodayKey(),
        accountId: editEntry?.accountId ?? "",
        description: editEntry?.description ?? "",
        notes: editEntry?.notes ?? "",
        counterId: editEntry?.counterAccountId ?? EXTERNAL,
      });
    }
  }, [open, editEntry, defaultType, form]);

  // Default the account to the first savings account on create.
  useEffect(() => {
    if (open && !editEntry && !form.getValues("accountId") && savingsAccounts.length > 0) {
      form.setValue("accountId", savingsAccounts[0].id);
    }
  }, [open, editEntry, form, savingsAccounts]);

  const onSubmit = async (values: FormValues) => {
    try {
      await saveEntry.mutateAsync({
        id: editEntry?.id,
        accountId: values.accountId,
        type: values.type,
        amount: Number(values.amount),
        date: values.date,
        description: values.description,
        notes: values.notes || null,
        counterAccountId: values.counterId === EXTERNAL ? null : values.counterId,
      });
      toast.success(
        editEntry
          ? "Savings entry updated — balances recalculated."
          : values.type === "DEPOSIT"
            ? values.counterId === EXTERNAL
              ? "Savings deposit recorded (external source)."
              : "Internal transfer saved — money moved between your accounts."
            : "Savings withdrawal recorded."
      );
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the savings entry.");
    }
  };

  const err = (name: keyof FormValues) => {
    const e = form.formState.errors[name];
    return e?.message ? <p className="mt-1.5 text-xs text-destructive">{e.message}</p> : null;
  };

  const amount = Number(amountStr || 0);
  const priorEffect = useMemo(() => {
    if (!editEntry || !selectedAccount) return 0;
    let eff = 0;
    if (editEntry.accountId === selectedAccount.id) {
      eff += editEntry.type === "DEPOSIT" ? editEntry.amount : -editEntry.amount;
    }
    if (editEntry.counterAccountId && editEntry.counterAccountId === selectedAccount.id) {
      eff += editEntry.type === "DEPOSIT" ? -editEntry.amount : editEntry.amount;
    }
    return eff;
  }, [editEntry, selectedAccount]);

  const baseBalance = selectedAccount ? Math.round((selectedAccount.balance - priorEffect) * 100) / 100 : 0;
  const projected =
    selectedAccount && amount > 0
      ? Math.round((entryType === "DEPOSIT" ? baseBalance + amount : baseBalance - amount) * 100) / 100
      : null;

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      icon={entryType === "WITHDRAWAL" ? <ArrowUpRight size={17} /> : <ArrowDownLeft size={17} />}
      iconClassName={entryType === "WITHDRAWAL" ? "bg-expense/12 text-expense border-expense/25" : "bg-savings/12 text-savings border-savings/25"}
      title={editEntry ? "Edit Savings Entry" : entryType === "WITHDRAWAL" ? "Withdraw From Savings" : "Add Savings"}
      description={
        entryType === "WITHDRAWAL"
          ? "Take money out of a savings account — optionally moving it to another tracked account."
          : "Money moved from a tracked account is an internal transfer (not income); external sources bring new money into your savings."
      }
      submitLabel={editEntry ? "Save Changes" : entryType === "WITHDRAWAL" ? "Record Withdrawal" : "Add Savings"}
      submitIcon={editEntry ? <Pencil size={14} /> : <Plus size={14} />}
      pending={saveEntry.isPending}
      onSubmit={() => void form.handleSubmit(onSubmit)()}
    >
      {/* Deposit / Withdrawal toggle */}
      <div className="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Entry type">
        {(["DEPOSIT", "WITHDRAWAL"] as const).map((t) => {
          const active = entryType === t;
          return (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => form.setValue("type", t)}
              className={cn(
                "flex items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition-all",
                t === "DEPOSIT"
                  ? active
                    ? "border-savings/60 bg-savings/12 text-savings shadow-md shadow-savings/10"
                    : "border-border text-muted-foreground hover:border-savings/40 hover:text-savings"
                  : active
                    ? "border-expense/60 bg-expense/12 text-expense shadow-md shadow-expense/10"
                    : "border-border text-muted-foreground hover:border-expense/40 hover:text-expense"
              )}
            >
              {t === "DEPOSIT" ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
              {t === "DEPOSIT" ? "Deposit" : "Withdrawal"}
            </button>
          );
        })}
      </div>

      {/* Savings account + date */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <Label htmlFor="sv-account">Savings Account <span className="text-destructive">*</span></Label>
          {accountsLoading ? (
            <Skeleton className="mt-1.5 h-10 w-full" />
          ) : (
            <Select value={accountId} onValueChange={(v) => form.setValue("accountId", v, { shouldValidate: true })}>
              <SelectTrigger id="sv-account" className="mt-1.5 w-full"><SelectValue placeholder="Select account" /></SelectTrigger>
              <SelectContent>
                {(savingsAccounts.length > 0 ? savingsAccounts : accounts).map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name} · {fin.money(a.balance, { compact: true })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {err("accountId")}
        </div>
        <div>
          <Label htmlFor="sv-date">Date <span className="text-destructive">*</span></Label>
          <div className="relative mt-1.5">
            <CalendarDays size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input id="sv-date" type="date" className="pl-9" {...form.register("date")} />
          </div>
          {err("date")}
        </div>
      </div>

      {/* Amount */}
      <div>
        <Label htmlFor="sv-amount">Amount <span className="text-destructive">*</span></Label>
        <div className="relative mt-1.5">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-semibold pointer-events-none">
            {getCurrencySymbol(fin.currency)}
          </span>
          <Input id="sv-amount" inputMode="decimal" placeholder="0.00" autoComplete="off" className="h-12 pl-10 pr-16 text-lg font-semibold finora-numeric" {...form.register("amount")} />
          <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[0.65rem] text-muted-foreground uppercase tracking-wider">{fin.currency}</span>
        </div>
        {err("amount")}
      </div>

      {/* Internal / external source */}
      <div>
        <Label htmlFor="sv-source">{entryType === "DEPOSIT" ? "Source of Money" : "Destination (optional)"}</Label>
        <Select value={counterId || EXTERNAL} onValueChange={(v) => form.setValue("counterId", v)}>
          <SelectTrigger id="sv-source" className="mt-1.5 w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            {entryType === "DEPOSIT" && <SelectItem value={EXTERNAL}>External (new money entering savings)</SelectItem>}
            {entryType === "WITHDRAWAL" && <SelectItem value={EXTERNAL}>Outside your tracked accounts</SelectItem>}
            {counterOptions.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.name} · {fin.money(a.balance, { compact: true })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="mt-1.5 text-[0.68rem] leading-snug text-muted-foreground">
          {counterId === EXTERNAL
            ? entryType === "DEPOSIT"
              ? "External money increases your total savings without touching other accounts."
              : "The withdrawn amount leaves your tracked accounts entirely."
            : entryType === "DEPOSIT"
              ? `Internal transfer — ${counterAccount?.name} is debited, so total wealth stays unchanged (never counted as income).`
              : `The money moves to ${counterAccount?.name} — still yours, just relocated.`}
        </p>
      </div>

      {/* Description + notes */}
      <div>
        <Label htmlFor="sv-desc">Description <span className="text-destructive">*</span></Label>
        <Input id="sv-desc" placeholder={entryType === "DEPOSIT" ? "e.g. Monthly savings from salary" : "e.g. Emergency withdrawal"} className="mt-1.5" {...form.register("description")} />
        {err("description")}
      </div>
      <div>
        <Label htmlFor="sv-notes">Notes <span className="text-muted-foreground font-normal">(optional)</span></Label>
        <Textarea id="sv-notes" rows={2} placeholder="Any additional details…" className="mt-1.5 resize-none" {...form.register("notes")} />
      </div>

      {/* Live balance projection */}
      {projected != null && selectedAccount && (
        <div className="rounded-xl border border-border/70 bg-muted/25 p-3.5 text-xs leading-relaxed">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">
              {editEntry && priorEffect !== 0 ? "Balance before entry" : "Current balance"}
            </span>
            <span className="font-semibold finora-numeric">{fin.money(baseBalance)}</span>
          </div>
          <div className="mt-1 flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{entryType === "DEPOSIT" ? "This deposit" : "This withdrawal"}</span>
            <span className={cn("font-semibold finora-numeric", entryType === "DEPOSIT" ? "text-income" : "text-expense")}>
              {entryType === "DEPOSIT" ? "+" : "−"}{fin.money(amount)}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-border/70 pt-1.5">
            <span className="text-muted-foreground">Balance after</span>
            <span className={cn("font-bold finora-numeric", projected < 0 ? "text-destructive" : "")}>{fin.money(projected)}</span>
          </div>
          {projected < 0 && (
            <p className="mt-1.5 text-destructive">This exceeds the account balance — enable overdraft on the account to allow it.</p>
          )}
          {selectedAccount.minBalance != null && projected < selectedAccount.minBalance && projected >= 0 && (
            <p className="mt-1.5 text-savings">Heads-up: this takes the account below its {fin.money(selectedAccount.minBalance)} minimum-balance alert.</p>
          )}
        </div>
      )}
    </ModalShell>
  );
}
