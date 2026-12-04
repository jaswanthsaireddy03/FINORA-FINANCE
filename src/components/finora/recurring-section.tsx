"use client";

import { useState } from "react";
import { toast } from "sonner";
import { useDeleteRecurring, useRecurring, useSaveRecurring } from "@/lib/hooks";
import type { Recurring } from "@/lib/types";
import { FREQUENCY_LABELS } from "@/lib/constants";
import { dateKey, formatDate } from "@/lib/format";
import { CategoryBadge, ConfirmDialog, EmptyState, SectionCard, useFin } from "@/components/finora/shared";
import { RecurringModal } from "@/components/finora/recurring-modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { CalendarClock, Pause, Pencil, Play, Plus, Repeat, Trash2 } from "lucide-react";

export function RecurringSection() {
  const { data: recurrings, isLoading } = useRecurring();
  const saveRecurring = useSaveRecurring();
  const deleteRecurring = useDeleteRecurring();
  const [modalOpen, setModalOpen] = useState(false);
  const [editItem, setEditItem] = useState<Recurring | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Recurring | null>(null);
  const fin = useFin();

  const list = recurrings ?? [];

  const toggleActive = async (r: Recurring) => {
    try {
      await saveRecurring.mutateAsync({
        id: r.id,
        type: r.type,
        amount: r.amount,
        description: r.description,
        notes: r.notes,
        categoryId: r.categoryId,
        frequency: r.frequency,
        startDate: dateKey(r.startDate),
        isActive: !r.isActive,
      });
      toast.success(r.isActive ? `"${r.description}" paused.` : `"${r.description}" resumed.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update the recurring transaction.");
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      const res = await deleteRecurring.mutateAsync(deleteTarget.id);
      toast.success(`Recurring removed. ${res.transactionsKept} posted transaction${res.transactionsKept === 1 ? "" : "s"} kept in your ledger.`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the recurring transaction.");
    }
  };

  return (
    <SectionCard
      icon={Repeat}
      title="Recurring Transactions"
      description="Automations that post on schedule"
      actions={
        <Button size="sm" variant="outline" onClick={() => { setEditItem(null); setModalOpen(true); }}>
          <Plus size={14} className="mr-1.5" /> New Recurring
        </Button>
      }
    >
      {isLoading ? (
        <div className="space-y-3">{[0, 1].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}</div>
      ) : list.length === 0 ? (
        <EmptyState
          icon={Repeat}
          title="No recurring transactions"
          description="Automate salary, rent, EMI, bills and subscriptions — FINORA posts them exactly once per period and notifies you."
          action={
            <Button size="sm" onClick={() => { setEditItem(null); setModalOpen(true); }} className="font-medium">
              <Plus size={14} className="mr-1.5" /> Create Recurring
            </Button>
          }
        />
      ) : (
        <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
          {list.map((r) => (
            <div key={r.id} className={cn(
              "rounded-xl border p-3.5 group transition-colors",
              r.isActive ? "border-border/70 bg-card/60" : "border-border/50 bg-muted/25 opacity-75"
            )}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-semibold truncate">{r.description}</p>
                    <Badge variant="secondary" className="rounded-full gap-1 bg-primary/10 text-primary border-primary/25 text-[0.62rem]">
                      <Repeat size={10} /> {FREQUENCY_LABELS[r.frequency]}
                    </Badge>
                    {!r.isActive && (
                      <Badge variant="secondary" className="rounded-full bg-muted text-muted-foreground border-border text-[0.62rem]">
                        <Pause size={10} className="mr-0.5" /> Paused
                      </Badge>
                    )}
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 flex-wrap text-xs text-muted-foreground">
                    <CategoryBadge category={r.category} />
                    <span className={cn("font-semibold finora-numeric", r.type === "INCOME" ? "text-income" : "text-expense")}>
                      {r.type === "INCOME" ? "+" : "−"}{fin.money(r.amount)}
                    </span>
                  </div>
                </div>
                <div className="flex gap-0.5 opacity-60 group-hover:opacity-100 transition-opacity">
                  <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={r.isActive ? `Pause ${r.description}` : `Resume ${r.description}`}
                    onClick={() => void toggleActive(r)} disabled={saveRecurring.isPending}>
                    {r.isActive ? <Pause size={13} /> : <Play size={13} />}
                  </Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={`Edit ${r.description}`} onClick={() => { setEditItem(r); setModalOpen(true); }}>
                    <Pencil size={13} />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" aria-label={`Delete ${r.description}`} onClick={() => setDeleteTarget(r)}>
                    <Trash2 size={13} />
                  </Button>
                </div>
              </div>
              <p className="mt-2 flex items-center gap-1.5 text-[0.68rem] text-muted-foreground">
                <CalendarClock size={11} />
                {r.isActive ? (
                  <>Next: <span className="text-foreground font-medium">{formatDate(r.nextRunDate, "MMM dd, yyyy")}</span></>
                ) : (
                  <>Paused — resume to continue scheduling</>
                )}
                {r.lastRunDate && <> · Last posted {formatDate(r.lastRunDate, "MMM dd, yyyy")}</>}
              </p>
            </div>
          ))}
        </div>
      )}

      <RecurringModal open={modalOpen} onOpenChange={setModalOpen} editRecurring={editItem} />
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Remove "${deleteTarget?.description}"?`}
        description="Future postings stop. Transactions already posted stay in your ledger as history."
        confirmLabel="Remove Recurring"
        onConfirm={() => void confirmDelete()}
        loading={deleteRecurring.isPending}
      />
    </SectionCard>
  );
}
