"use client";

import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useAccounts, useSaveTransfer, useCancelTransfer } from "@/lib/hooks";
import type { AccountTransferInfo } from "@/lib/types";
import { ModalShell } from "@/components/finora/modal-shell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, useFin } from "@/components/finora/shared";
import { useState } from "react";
import { dateKey, localTodayKey, getCurrencySymbol } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ArrowLeftRight, ArrowRight, CalendarDays, Pencil, Plus } from "lucide-react";

const schema = z.object({
  fromAccountId: z.string().min(1, "Select the source account"),
  toAccountId: z.string().min(1, "Select the destination account"),
  amount: z.string().refine((v) => Number(v) > 0, "Amount must be greater than zero").refine((v) => Number(v) <= 999_999_999, "Amount is too large"),
  date: z.string().min(1, "Select a date"),
  description: z.string().trim().min(1, "Description is required").max(120),
  notes: z.string().max(500).optional(),
});

type FormValues = z.infer<typeof schema>;

export function TransferModal({
  open,
  onOpenChange,
  editTransfer,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editTransfer?: AccountTransferInfo | null;
}) {
  const saveTransfer = useSaveTransfer();
  const cancelTransfer = useCancelTransfer();
  const fin = useFin();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const { data: accountsData, isLoading: accountsLoading } = useAccounts();

  const accounts = useMemo(() => (accountsData?.accounts ?? []).filter((a) => a.status === "ACTIVE"), [accountsData]);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { fromAccountId: "", toAccountId: "", amount: "", date: localTodayKey(), description: "", notes: "" },
  });

  const fromId = form.watch("fromAccountId");
  const toId = form.watch("toAccountId");
  const amountStr = form.watch("amount");
  const from = accounts.find((a) => a.id === fromId);
  const to = accounts.find((a) => a.id === toId);
  const amount = Number(amountStr || 0);

  useEffect(() => {
    if (open) {
      form.reset({
        fromAccountId: editTransfer?.fromAccountId ?? "",
        toAccountId: editTransfer?.toAccountId ?? "",
        amount: editTransfer ? String(editTransfer.amount) : "",
        date: editTransfer ? dateKey(editTransfer.date) : localTodayKey(),
        description: editTransfer?.description ?? "",
        notes: editTransfer?.notes ?? "",
      });
      setConfirmCancel(false);
    }
  }, [open, editTransfer, form]);

  const onSubmit = async (values: FormValues) => {
    if (values.fromAccountId === values.toAccountId) {
      form.setError("toAccountId", { message: "Source and destination must be different accounts." });
      return;
    }
    try {
      await saveTransfer.mutateAsync({
        id: editTransfer?.id,
        fromAccountId: values.fromAccountId,
        toAccountId: values.toAccountId,
        amount: Number(values.amount),
        date: values.date,
        description: values.description,
        notes: values.notes || null,
      });
      toast.success(
        editTransfer
          ? "Transfer updated — both balances recalculated."
          : `${fin.money(Number(values.amount))} moved from ${from?.name ?? "account"} to ${to?.name ?? "account"}. Transfers are never counted as income or expenses.`
      );
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save the transfer.");
    }
  };

  const onCancelTransfer = async () => {
    if (!editTransfer) return;
    try {
      await cancelTransfer.mutateAsync(editTransfer.id);
      toast.success("Transfer cancelled — the money was returned to the source account.");
      setConfirmCancel(false);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not cancel the transfer.");
    }
  };

  const err = (name: keyof FormValues) => {
    const e = form.formState.errors[name];
    return e?.message ? <p className="mt-1.5 text-xs text-destructive">{e.message}</p> : null;
  };

  const insufficient = from && amount > 0 && amount > from.balance && !from.allowOverdraft;

  return (
    <>
      <ModalShell
        open={open}
        onOpenChange={onOpenChange}
        icon={<ArrowLeftRight size={17} />}
        iconClassName="bg-primary/12 text-primary border-primary/25"
        title={editTransfer ? "Edit Transfer" : "Transfer Between Accounts"}
        description="Move money between your own accounts. Transfers are internal — they never count as income or expenses."
        submitLabel={editTransfer ? "Save Changes" : "Transfer"}
        submitIcon={editTransfer ? <Pencil size={14} /> : <Plus size={14} />}
        submitDisabled={insufficient}
        pending={saveTransfer.isPending}
        onSubmit={() => void form.handleSubmit(onSubmit)()}
        footerExtra={
          editTransfer && editTransfer.status === "COMPLETED" ? (
            <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setConfirmCancel(true)} disabled={cancelTransfer.isPending}>
              Cancel Transfer
            </Button>
          ) : undefined
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <Label htmlFor="tr-from">From Account <span className="text-destructive">*</span></Label>
            {accountsLoading ? (
              <Skeleton className="mt-1.5 h-10 w-full" />
            ) : (
              <Select value={fromId} onValueChange={(v) => form.setValue("fromAccountId", v, { shouldValidate: true })}>
                <SelectTrigger id="tr-from" className="mt-1.5 w-full"><SelectValue placeholder="Source" /></SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} · {fin.money(a.balance, { compact: true })}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {err("fromAccountId")}
          </div>
          <div className="min-w-0">
            <Label htmlFor="tr-to">To Account <span className="text-destructive">*</span></Label>
            <Select value={toId} onValueChange={(v) => form.setValue("toAccountId", v, { shouldValidate: true })}>
              <SelectTrigger id="tr-to" className="mt-1.5 w-full"><SelectValue placeholder="Destination" /></SelectTrigger>
              <SelectContent>
                {accounts.filter((a) => a.id !== fromId).map((a) => (
                  <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {err("toAccountId")}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label htmlFor="tr-amount">Amount <span className="text-destructive">*</span></Label>
            <div className="relative mt-1.5">
              <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground text-sm font-semibold pointer-events-none">
                {getCurrencySymbol(fin.currency)}
              </span>
              <Input id="tr-amount" inputMode="decimal" placeholder="0.00" autoComplete="off" className="h-12 pl-10 pr-16 text-lg font-semibold finora-numeric" {...form.register("amount")} />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-[0.65rem] text-muted-foreground uppercase tracking-wider">{fin.currency}</span>
            </div>
            {err("amount")}
          </div>
          <div>
            <Label htmlFor="tr-date">Date <span className="text-destructive">*</span></Label>
            <div className="relative mt-1.5">
              <CalendarDays size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <Input id="tr-date" type="date" className="pl-9" {...form.register("date")} />
            </div>
            {err("date")}
          </div>
        </div>

        <div>
          <Label htmlFor="tr-desc">Description <span className="text-destructive">*</span></Label>
          <Input id="tr-desc" placeholder="e.g. Move savings to HDFC" className="mt-1.5" {...form.register("description")} />
          {err("description")}
        </div>
        <div>
          <Label htmlFor="tr-notes">Notes <span className="text-muted-foreground font-normal">(optional)</span></Label>
          <Textarea id="tr-notes" rows={2} placeholder="Any additional details…" className="mt-1.5 resize-none" {...form.register("notes")} />
        </div>

        {/* Live effect preview */}
        {from && to && amount > 0 && (
          <div className={cn("rounded-xl border p-3.5 text-xs leading-relaxed", insufficient ? "border-destructive/40 bg-destructive/10" : "border-border/70 bg-muted/25")}>
            <div className="flex items-center justify-center gap-2 font-medium text-muted-foreground">
              <span className="finora-numeric">{from.name}</span>
              <ArrowRight size={13} className="text-primary" />
              <span className="finora-numeric">{to.name}</span>
            </div>
            <div className="mt-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground truncate">{from.name} after</span>
                <span className={cn("font-semibold finora-numeric shrink-0", from.balance - amount < 0 && "text-destructive")}>{fin.money(from.balance - amount)}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground truncate">{to.name} after</span>
                <span className="font-semibold finora-numeric shrink-0 text-income">{fin.money(to.balance + amount)}</span>
              </div>
            </div>
            {insufficient ? (
              <p className="mt-2 text-destructive">Insufficient balance in {from.name} ({fin.money(from.balance)} available). Enable overdraft or reduce the amount.</p>
            ) : (
              <p className="mt-2 text-[0.65rem] text-muted-foreground">Total wealth stays {fin.money((from.balance - amount) + (to.balance + amount))} — transfers never change your combined balance.</p>
            )}
          </div>
        )}
      </ModalShell>

      {editTransfer && (
        <ConfirmDialog
          open={confirmCancel}
          onOpenChange={setConfirmCancel}
          title={`Cancel this transfer of ${fin.money(editTransfer.amount)}?`}
          description={`${editTransfer.fromName} → ${editTransfer.toName}. The amount is returned to the source account and the transfer is kept as CANCELLED for audit.`}
          confirmLabel="Cancel Transfer"
          onConfirm={() => void onCancelTransfer()}
          loading={cancelTransfer.isPending}
        />
      )}
    </>
  );
}
