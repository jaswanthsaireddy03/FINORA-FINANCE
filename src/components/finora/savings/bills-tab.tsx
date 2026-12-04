"use client";

// Bills & EMI tab (Module 7.B): upcoming + overdue bills, reminders, mark-paid
// (advances the due date, optionally records a real expense).
import { useMemo, useState } from "react";
import { useBills, useDeleteBill, usePayBill } from "@/lib/hooks";
import { toast } from "sonner";
import { ConfirmDialog, EmptyState, SectionCard, useFin } from "@/components/finora/shared";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FREQUENCY_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SavingsActions } from "@/components/finora/savings/overview-tab";
import type { RecurringBillInfo } from "@/lib/types";
import { useFinoraStore } from "@/lib/store";
import { AlertCircle, Bell, CalendarClock, Check, Pencil, Plus, Receipt, Trash2 } from "lucide-react";

export function BillsTab({ actions }: { actions: SavingsActions }) {
  const fin = useFin();
  const { data, isLoading } = useBills();
  const deleteBill = useDeleteBill();
  const payBill = usePayBill();
  const [deleteTarget, setDeleteTarget] = useState<RecurringBillInfo | null>(null);
  const [payTarget, setPayTarget] = useState<RecurringBillInfo | null>(null);
  const [recordExpense, setRecordExpense] = useState(true);
  const openTxModal = useFinoraStore((s) => s.openTxModal);

  const bills = useMemo(() => data?.bills ?? [], [data]);
  const active = bills.filter((b) => b.isActive);
  const overdue = active.filter((b) => b.daysUntilDue < 0);
  const dueSoon = active.filter((b) => b.daysUntilDue >= 0 && b.daysUntilDue <= b.reminderDaysBefore);
  const upcoming = active.filter((b) => b.daysUntilDue > b.reminderDaysBefore);
  const inactive = bills.filter((b) => !b.isActive);
  const totalDue = active.reduce((s, b) => s + b.amount, 0);

  const onPay = async () => {
    if (!payTarget) return;
    try {
      const res = await payBill.mutateAsync({ id: payTarget.id, recordExpense });
      toast.success(
        recordExpense && res.expenseRecorded
          ? `"${payTarget.name}" marked paid — expense recorded and the next due date advanced.`
          : `"${payTarget.name}" marked paid — next due date advanced.`
      );
      setPayTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not mark the bill as paid.");
    }
  };

  const BillRow = ({ bill }: { bill: RecurringBillInfo }) => {
    const overdueFlag = bill.daysUntilDue < 0;
    const dueSoonFlag = !overdueFlag && bill.daysUntilDue <= bill.reminderDaysBefore;
    return (
      <div className={cn(
        "flex flex-col gap-2.5 rounded-xl border p-3.5 sm:flex-row sm:items-center",
        overdueFlag ? "border-destructive/30 bg-destructive/6" : dueSoonFlag ? "border-savings/30 bg-savings/6" : "border-border/70 bg-card"
      )}>
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <span className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border",
            overdueFlag ? "bg-destructive/12 text-destructive border-destructive/25" : dueSoonFlag ? "bg-savings/12 text-savings border-savings/25" : "bg-primary/12 text-primary border-primary/25"
          )}>
            <Receipt size={17} />
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold">
              <span className="truncate">{bill.name}</span>
              <span className="finora-numeric text-muted-foreground font-normal">{fin.money(bill.amount)}</span>
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1"><CalendarClock size={11} /> {formatDate(bill.dueDate, "MMM dd, yyyy")}</span>
              <span>· {FREQUENCY_LABELS[bill.frequency]}</span>
              {bill.accountName ? <span className="truncate">· paid via {bill.accountName}</span> : null}
            </p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 sm:justify-end">
          {overdueFlag ? (
            <Badge className="rounded-full bg-destructive/12 text-destructive border-destructive/25 text-[0.62rem]">
              <AlertCircle size={10} className="mr-0.5" /> {Math.abs(bill.daysUntilDue)}d overdue
            </Badge>
          ) : dueSoonFlag ? (
            <Badge className="rounded-full bg-savings/12 text-savings border-savings/25 text-[0.62rem]">
              <Bell size={10} className="mr-0.5" /> {bill.daysUntilDue === 0 ? "Due today" : `in ${bill.daysUntilDue}d`}
            </Badge>
          ) : (
            <Badge variant="secondary" className="rounded-full text-[0.62rem]">in {bill.daysUntilDue}d</Badge>
          )}
          <div className="flex gap-0.5">
            <Button size="sm" className="h-7 px-2.5 text-xs" onClick={() => { setRecordExpense(true); setPayTarget(bill); }} disabled={payBill.isPending}>
              <Check size={13} className="mr-1" /> Mark Paid
            </Button>
            <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Edit ${bill.name}`} onClick={() => actions.openBillModal(bill)}>
              <Pencil size={13} />
            </Button>
            <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive hover:text-destructive" aria-label={`Delete ${bill.name}`} onClick={() => setDeleteTarget(bill)}>
              <Trash2 size={13} />
            </Button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      <SectionCard
        icon={Bell}
        title="Bills & EMI"
        description={active.length === 0 ? "Track bills, EMIs and subscriptions with reminders" : `${active.length} active · ${fin.money(totalDue, { compact: true })} scheduled${overdue.length > 0 ? ` · ${overdue.length} overdue` : ""}`}
        actions={<Button size="sm" onClick={() => actions.openBillModal(null)}><Plus size={14} className="mr-1.5" /> Add Bill</Button>}
      >
        {isLoading ? (
          <div className="space-y-2.5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-20 rounded-xl" />)}</div>
        ) : bills.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="No bills tracked yet"
            description="Add electricity, rent, EMI or subscription bills — FINORA reminds you before each due date."
            action={<Button size="sm" onClick={() => actions.openBillModal(null)}><Plus size={14} className="mr-1.5" /> Add Bill</Button>}
          />
        ) : (
          <div className="space-y-4">
            {overdue.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-destructive">Overdue</p>
                <div className="space-y-2.5">{overdue.map((b) => <BillRow key={b.id} bill={b} />)}</div>
              </div>
            )}
            {dueSoon.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-savings">Due Soon</p>
                <div className="space-y-2.5">{dueSoon.map((b) => <BillRow key={b.id} bill={b} />)}</div>
              </div>
            )}
            {upcoming.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Upcoming</p>
                <div className="space-y-2.5">{upcoming.map((b) => <BillRow key={b.id} bill={b} />)}</div>
              </div>
            )}
            {inactive.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Paused</p>
                <div className="space-y-2.5 opacity-70">{inactive.map((b) => <BillRow key={b.id} bill={b} />)}</div>
              </div>
            )}
          </div>
        )}
      </SectionCard>

      {/* Mark-paid dialog with optional expense recording */}
      {payTarget && (
        <Dialog open={!!payTarget} onOpenChange={(o) => !o && setPayTarget(null)}>
          <DialogContent className="max-w-md max-h-[88dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl border bg-income/12 text-income border-income/25">
                  <Check size={17} />
                </span>
                Mark "{payTarget.name}" as paid?
              </DialogTitle>
              <DialogDescription>
                {fin.money(payTarget.amount)} · due {formatDate(payTarget.dueDate, "MMM dd, yyyy")} — the next due date advances by one {FREQUENCY_LABELS[payTarget.frequency].toLowerCase()} period.
              </DialogDescription>
            </DialogHeader>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/20 p-3.5">
              <div className="min-w-0">
                <p className="text-sm font-medium">Also record as expense</p>
                <p className="mt-0.5 text-xs text-muted-foreground leading-snug">
                  {payTarget.accountName
                    ? `Records the payment through ${payTarget.accountName}, debiting its balance.`
                    : "Records the payment in your transaction ledger using the linked account."}
                </p>
              </div>
              <Switch checked={recordExpense} onCheckedChange={setRecordExpense} aria-label="Also record as expense" />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
              <Button type="button" variant="ghost" onClick={() => {
                const target = payTarget;
                setPayTarget(null);
                openTxModal({ defaultType: "EXPENSE", prefill: { amount: target.amount, description: `${target.name} (bill payment)` } });
              }}>
                Fill full expense instead
              </Button>
              <Button type="button" onClick={() => void onPay()} disabled={payBill.isPending} className="font-semibold">
                {payBill.isPending ? "Saving…" : "Mark Paid"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Delete "${deleteTarget?.name}"?`}
        description="Only the tracking entry is removed — any recorded payment expenses stay in your ledger."
        confirmLabel="Delete Bill"
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await deleteBill.mutateAsync(deleteTarget.id);
            toast.success(`Bill "${deleteTarget.name}" removed.`);
            setDeleteTarget(null);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Could not delete the bill.");
          }
        }}
        loading={deleteBill.isPending}
      />
    </div>
  );
}
