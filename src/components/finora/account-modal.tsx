"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useAccounts, useSaveAccount, useDeleteAccount } from "@/lib/hooks";
import type { BankAccountInfo, AccountType, AccountPurpose } from "@/lib/types";
import { ModalShell } from "@/components/finora/modal-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ConfirmDialog } from "@/components/finora/shared";
import { getCurrencySymbol } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Landmark, Pencil, Plus, ShieldAlert, Wallet } from "lucide-react";

const ACCOUNT_TYPES: { value: AccountType; label: string }[] = [
  { value: "SAVINGS", label: "Savings Account" },
  { value: "SALARY", label: "Salary Account" },
  { value: "CURRENT", label: "Current Account" },
  { value: "CASH", label: "Cash" },
  { value: "OTHER", label: "Other" },
];

const ACCOUNT_PURPOSES: { value: AccountPurpose; label: string; hint?: string }[] = [
  { value: "DAILY", label: "Daily Expenses" },
  { value: "SAVINGS", label: "Savings" },
  { value: "SALARY", label: "Salary" },
  { value: "EMERGENCY", label: "Emergency Fund" },
  { value: "INVESTMENT", label: "Investments" },
  { value: "OTHER", label: "Other" },
];

const schema = z.object({
  name: z.string().trim().min(1, "Account name is required").max(60),
  bankName: z.string().trim().max(60),
  type: z.enum(["SAVINGS", "SALARY", "CURRENT", "CASH", "OTHER"]),
  last4: z.string().regex(/^\d{0,4}$/, "Last 4 digits only").optional(),
  openingBalance: z.string().refine((v) => v === "" || (Number.isFinite(Number(v)) && Number(v) >= -999_999_999), "Enter a valid amount"),
  purpose: z.enum(["DAILY", "SAVINGS", "SALARY", "EMERGENCY", "INVESTMENT", "OTHER"]),
  minBalance: z.string().refine((v) => v === "" || (Number.isFinite(Number(v)) && Number(v) >= 0), "Enter a valid minimum"),
  allowOverdraft: z.boolean(),
  status: z.enum(["ACTIVE", "INACTIVE"]),
});

type FormValues = z.infer<typeof schema>;

export function AccountModal({
  open,
  onOpenChange,
  editAccount,
  currency,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editAccount?: BankAccountInfo | null;
  currency: string;
}) {
  const saveAccount = useSaveAccount();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { name: "", bankName: "", type: "SAVINGS", last4: "", openingBalance: "0", purpose: "SAVINGS", minBalance: "", allowOverdraft: false, status: "ACTIVE" },
  });

  useEffect(() => {
    if (open) {
      form.reset({
        name: editAccount?.name ?? "",
        bankName: editAccount?.bankName ?? "",
        type: (editAccount?.type ?? "SAVINGS") as FormValues["type"],
        last4: editAccount?.last4 ?? "",
        openingBalance: editAccount ? String(editAccount.openingBalance) : "0",
        purpose: (editAccount?.purpose ?? "SAVINGS") as FormValues["purpose"],
        minBalance: editAccount?.minBalance != null ? String(editAccount.minBalance) : "",
        allowOverdraft: editAccount?.allowOverdraft ?? false,
        status: (editAccount?.status ?? "ACTIVE") as FormValues["status"],
      });
      setConfirmDelete(false);
    }
  }, [open, editAccount, form]);

  const type = form.watch("type");
  const isSavingsMarked = form.watch("purpose") === "SAVINGS" || form.watch("purpose") === "EMERGENCY" || form.watch("type") === "SAVINGS";

  const onSubmit = async (values: FormValues) => {
    try {
      await saveAccount.mutateAsync({
        id: editAccount?.id,
        name: values.name,
        bankName: values.bankName,
        type: values.type,
        last4: values.last4 || null,
        openingBalance: Number(values.openingBalance || 0),
        purpose: values.purpose,
        minBalance: values.minBalance === "" ? null : Number(values.minBalance),
        allowOverdraft: values.allowOverdraft,
        status: values.status,
      });
      toast.success(editAccount ? `Account "${values.name}" updated. Balances recalculated.` : `Account "${values.name}" created.`);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the account.");
    }
  };

  const err = (name: keyof FormValues) => {
    const e = form.formState.errors[name];
    return e?.message ? <p className="mt-1.5 text-xs text-destructive">{e.message}</p> : null;
  };

  return (
    <>
      <ModalShell
        open={open}
        onOpenChange={onOpenChange}
        icon={<Landmark size={17} />}
        iconClassName={isSavingsMarked ? "bg-savings/12 text-savings border-savings/25" : "bg-primary/12 text-primary border-primary/25"}
        title={editAccount ? "Edit Bank Account" : "New Bank Account"}
        description={
          editAccount
            ? "Balances are derived from records, so edits recalculate everything automatically."
            : "Track a bank account, wallet or cash. FINORA never asks for full account numbers, PINs or passwords."
        }
        submitLabel={editAccount ? "Save Changes" : "Create Account"}
        submitIcon={editAccount ? <Pencil size={14} /> : <Plus size={14} />}
        pending={saveAccount.isPending}
        onSubmit={() => void form.handleSubmit(onSubmit)()}
        footerExtra={
          editAccount ? (
            <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setConfirmDelete(true)} disabled={saveAccount.isPending}>
              Delete
            </Button>
          ) : undefined
        }
      >
        <div>
          <Label htmlFor="acc-name">Account Name <span className="text-destructive">*</span></Label>
          <Input id="acc-name" placeholder={type === "CASH" ? "e.g. Cash Wallet" : "e.g. SBI Savings"} className="mt-1.5" {...form.register("name")} />
          {err("name")}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="acc-type">Account Type <span className="text-destructive">*</span></Label>
            <Select value={form.watch("type")} onValueChange={(v) => form.setValue("type", v as FormValues["type"])}>
              <SelectTrigger id="acc-type" className="mt-1.5 w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{ACCOUNT_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="acc-bank">{type === "CASH" ? "Institution" : "Bank Name"}</Label>
            <Input id="acc-bank" placeholder={type === "CASH" ? "—" : "e.g. SBI"} className="mt-1.5" {...form.register("bankName")} />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="acc-purpose">Purpose <span className="text-destructive">*</span></Label>
            <Select value={form.watch("purpose")} onValueChange={(v) => form.setValue("purpose", v as FormValues["purpose"])}>
              <SelectTrigger id="acc-purpose" className="mt-1.5 w-full"><SelectValue /></SelectTrigger>
              <SelectContent>{ACCOUNT_PURPOSES.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="acc-last4">Last 4 Digits <span className="text-muted-foreground font-normal">(optional)</span></Label>
            <Input id="acc-last4" inputMode="numeric" maxLength={4} placeholder="1234" className="mt-1.5 finora-numeric" {...form.register("last4")} />
            {err("last4")}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="acc-opening">Opening Balance <span className="text-destructive">*</span></Label>
            <div className="relative mt-1.5">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-semibold pointer-events-none">
                {getCurrencySymbol(currency)}
              </span>
              <Input id="acc-opening" inputMode="decimal" placeholder="0" className="pl-9 finora-numeric" {...form.register("openingBalance")} />
            </div>
            {err("openingBalance")}
          </div>
          <div>
            <Label htmlFor="acc-min">Minimum Balance <span className="text-muted-foreground font-normal">(alert)</span></Label>
            <div className="relative mt-1.5">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-semibold pointer-events-none">
                {getCurrencySymbol(currency)}
              </span>
              <Input id="acc-min" inputMode="decimal" placeholder="Off" className="pl-9 finora-numeric" {...form.register("minBalance")} />
            </div>
            {err("minBalance")}
          </div>
        </div>

        <div className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-3.5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-medium flex items-center gap-1.5"><ShieldAlert size={14} className="text-savings" /> Allow overdraft</p>
              <p className="mt-0.5 text-xs text-muted-foreground leading-snug">Permit expenses that push this account below zero. Blocked by default.</p>
            </div>
            <Switch checked={form.watch("allowOverdraft")} onCheckedChange={(v) => form.setValue("allowOverdraft", v)} aria-label="Allow overdraft" />
          </div>
          {editAccount && (
            <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-3">
              <div className="min-w-0">
                <p className="text-sm font-medium flex items-center gap-1.5"><Wallet size={14} className="text-primary" /> Account status</p>
                <p className="mt-0.5 text-xs text-muted-foreground leading-snug">Inactive accounts are kept for history but excluded from new records.</p>
              </div>
              <div className="flex shrink-0 rounded-lg border border-border p-0.5">
                {(["ACTIVE", "INACTIVE"] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => form.setValue("status", s)}
                    className={cn(
                      "rounded-md px-2.5 py-1 text-xs font-semibold transition-colors",
                      form.watch("status") === s ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {s === "ACTIVE" ? "Active" : "Inactive"}
                  </button>
                ))}
              </div>
            </div>
          )}
          {isSavingsMarked && (
            <p className="rounded-lg bg-savings/10 border border-savings/25 px-3 py-2 text-xs text-savings leading-snug">
              This account is marked as savings — expenses paid from it trigger the savings spending warning, and its balance counts toward Total Savings.
            </p>
          )}
        </div>
      </ModalShell>

      {editAccount && (
        <DeleteAccountDialog
          account={editAccount}
          open={confirmDelete}
          onOpenChange={setConfirmDelete}
          onDone={() => onOpenChange(false)}
        />
      )}
    </>
  );
}

/** Delete is only allowed for accounts with NO records; accounts with history
 *  fall back to deactivation so transaction history is never destroyed. */
function DeleteAccountDialog({
  account,
  open,
  onOpenChange,
  onDone,
}: {
  account: BankAccountInfo;
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onDone: () => void;
}) {
  const deleteAccount = useDeleteAccount();
  const saveAccount = useSaveAccount();
  const { refetch } = useAccounts();

  const onConfirm = async () => {
    try {
      await deleteAccount.mutateAsync({ id: account.id });
      toast.success(`Account "${account.name}" deleted — it had no linked records.`);
      onOpenChange(false);
      onDone();
      void refetch();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("deactivate") || msg.toLowerCase().includes("history")) {
        try {
          await saveAccount.mutateAsync({
            id: account.id,
            name: account.name,
            bankName: account.bankName,
            type: account.type,
            last4: account.last4,
            openingBalance: account.openingBalance,
            purpose: account.purpose,
            minBalance: account.minBalance,
            allowOverdraft: account.allowOverdraft,
            status: "INACTIVE",
          });
          toast.info(`"${account.name}" has financial history, so it was deactivated instead — history stays intact.`);
          onOpenChange(false);
          onDone();
        } catch {
          toast.error("Could not remove the account. Please try again.");
        }
      } else {
        toast.error(msg || "Could not delete the account.");
      }
    }
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Delete "${account.name}"?`}
      description="Accounts with existing records are deactivated instead of deleted, so financial history is never destroyed."
      confirmLabel="Delete Account"
      onConfirm={() => void onConfirm()}
      loading={deleteAccount.isPending || saveAccount.isPending}
    />
  );
}
