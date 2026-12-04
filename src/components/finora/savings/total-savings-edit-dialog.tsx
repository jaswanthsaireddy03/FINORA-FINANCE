"use client";

// Edit Total Savings (Savings Overview): a small dialog that lets the user set
// the Total Savings figure directly. Balances in FINORA are derived from records,
// so the backend applies the exact difference (new total − current total) to
// the chosen savings account's opening balance — no history records are
// created, no transactions are touched, and every other figure recalculates
// automatically from the corrected baseline.
import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useAccounts, useSetTotalSavings } from "@/lib/hooks";
import { ModalShell } from "@/components/finora/modal-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useFin } from "@/components/finora/shared";
import { getCurrencySymbol } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ArrowDownRight, ArrowUpRight, Check, Landmark, PiggyBank } from "lucide-react";

const schema = z.object({
  amount: z
    .string()
    .refine((v) => v.trim() !== "" && Number.isFinite(Number(v)) && Number(v) >= 0, "Enter a valid amount (0 or more)")
    .refine((v) => Number(v) <= 999_999_999, "Amount is too large"),
  accountId: z.string(), // only used when the user has multiple savings accounts
});

type FormValues = z.infer<typeof schema>;

export function TotalSavingsEditDialog({
  open,
  onOpenChange,
  currentTotal,
  onAddAccount,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Current Total Savings from the summary (live, already query-cached). */
  currentTotal: number;
  /** Opens the New Account modal when the user has no savings account yet. */
  onAddAccount: () => void;
}) {
  const fin = useFin();
  const setTotal = useSetTotalSavings();
  const { data: accountsData, isLoading: accountsLoading } = useAccounts();

  const savingsAccounts = useMemo(
    () => (accountsData?.accounts ?? []).filter((a) => a.isSavings),
    [accountsData]
  );
  // Default target: the savings account holding the largest balance (matches
  // the backend's default when no account is chosen).
  const largest = useMemo(
    () => [...savingsAccounts].sort((a, b) => b.balance - a.balance)[0],
    [savingsAccounts]
  );

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { amount: "", accountId: "" },
  });

  useEffect(() => {
    if (open) {
      form.reset({ amount: "", accountId: largest?.id ?? "" });
    }
  }, [open, largest, form]);

  const amountStr = form.watch("amount");
  const accountId = form.watch("accountId");
  const parsedAmount = amountStr.trim() !== "" && Number.isFinite(Number(amountStr)) ? Number(amountStr) : null;
  const delta = parsedAmount != null ? Math.round((parsedAmount - currentTotal) * 100) / 100 : null;

  const onSubmit = async (values: FormValues) => {
    const multiple = savingsAccounts.length > 1;
    try {
      const res = await setTotal.mutateAsync({
        amount: Number(values.amount),
        accountId: multiple && values.accountId ? values.accountId : undefined,
      });
      toast.success(
        `Total savings updated to ${fin.money(res.totalSavings)} (was ${fin.money(res.previousTotalSavings)}).`
      );
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update the total savings.");
    }
  };

  const err = (name: keyof FormValues) => {
    const e = form.formState.errors[name];
    return e?.message ? <p className="mt-1.5 text-xs text-destructive">{e.message}</p> : null;
  };

  const multiple = savingsAccounts.length > 1;
  const selectedAccount = savingsAccounts.find((a) => a.id === accountId);

  return (
    <ModalShell
      open={open}
      onOpenChange={onOpenChange}
      icon={<PiggyBank size={17} />}
      iconClassName="bg-savings/12 text-savings border-savings/25"
      title="Edit Total Savings"
      description="Correct the total across your savings accounts. Your savings history stays exactly as it is — only the starting balance is adjusted so the total matches reality."
      submitLabel="Save Total"
      submitIcon={<Check size={14} />}
      pending={setTotal.isPending}
      pendingLabel="Saving…"
      submitDisabled={accountsLoading || savingsAccounts.length === 0}
      onSubmit={() => void form.handleSubmit(onSubmit)()}
    >
      {accountsLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : savingsAccounts.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border/70 bg-muted/20 p-6 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-full border border-savings/25 bg-savings/10 text-savings">
            <Landmark size={19} />
          </span>
          <div>
            <p className="text-sm font-semibold">No savings account yet</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Create a savings account first — then you can edit the total anytime from this card.
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            className="font-semibold"
            onClick={() => {
              onOpenChange(false);
              onAddAccount();
            }}
          >
            <PiggyBank size={14} className="mr-1.5" /> New Savings Account
          </Button>
        </div>
      ) : (
        <>
          {/* Current total */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/25 px-3.5 py-3">
            <span className="text-xs text-muted-foreground">Current total savings</span>
            <span className="text-sm font-bold finora-numeric text-savings">{fin.money(currentTotal)}</span>
          </div>

          {/* New total amount */}
          <div>
            <Label htmlFor="ts-amount">New Total Savings <span className="text-destructive">*</span></Label>
            <div className="relative mt-1.5">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-semibold pointer-events-none">
                {getCurrencySymbol(fin.currency)}
              </span>
              <Input
                id="ts-amount"
                inputMode="decimal"
                placeholder="0.00"
                autoComplete="off"
                className="h-12 pl-10 pr-16 text-lg font-semibold finora-numeric"
                {...form.register("amount")}
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[0.65rem] text-muted-foreground uppercase tracking-wider">
                {fin.currency}
              </span>
            </div>
            {err("amount")}
          </div>

          {/* Account selector — only when there are multiple savings accounts */}
          {multiple && (
            <div>
              <Label htmlFor="ts-account">Adjust Which Account</Label>
              <Select value={accountId} onValueChange={(v) => form.setValue("accountId", v)}>
                <SelectTrigger id="ts-account" className="mt-1.5 w-full">
                  <SelectValue placeholder="Select account" />
                </SelectTrigger>
                <SelectContent>
                  {savingsAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} · {fin.money(a.balance, { compact: true })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-1.5 text-[0.68rem] leading-snug text-muted-foreground">
                The difference is applied to this account&apos;s starting balance. Other accounts are untouched.
              </p>
            </div>
          )}

          {/* Live change preview */}
          {delta != null && (
            <div className="rounded-xl border border-border/70 bg-muted/25 p-3.5 text-xs leading-relaxed">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Current total</span>
                <span className="font-semibold finora-numeric">{fin.money(currentTotal)}</span>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Change</span>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 font-semibold finora-numeric",
                    delta > 0 ? "text-income" : delta < 0 ? "text-expense" : "text-muted-foreground"
                  )}
                >
                  {delta > 0 ? <ArrowUpRight size={13} /> : delta < 0 ? <ArrowDownRight size={13} /> : null}
                  {delta > 0 ? "+" : delta < 0 ? "−" : ""}{fin.money(Math.abs(delta))}
                </span>
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-border/70 pt-1.5">
                <span className="text-muted-foreground">New total</span>
                <span className="font-bold finora-numeric">{fin.money(parsedAmount ?? 0)}</span>
              </div>
              {selectedAccount && Math.abs(delta) > 0 && (
                <p className="mt-1.5 text-[0.68rem] text-muted-foreground">
                  Applied to <span className="font-medium text-foreground">{selectedAccount.name}</span> — its balance
                  becomes {fin.money(Math.round((selectedAccount.balance + delta) * 100) / 100)}.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </ModalShell>
  );
}
