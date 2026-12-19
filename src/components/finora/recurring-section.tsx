"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { useDeleteRecurring, useRecurring, useSaveRecurring } from "@/lib/hooks";
import type { Recurring } from "@/lib/types";
import { FREQUENCY_LABELS } from "@/lib/constants";
import { dateKey, formatDate } from "@/lib/format";
import { CategoryBadge, ConfirmDialog, EmptyState, SectionCard, useFin } from "@/components/finora/shared";

const RecurringModal = dynamic(
  () => import("@/components/finora/recurring-modal").then((m) => m.RecurringModal),
  { ssr: false }
);
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  ArrowLeftRight,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Landmark,
  Pause,
  Pencil,
  Play,
  Plus,
  Repeat,
  Trash2,
} from "lucide-react";

const PAGE_SIZE = 4;

export function RecurringSection() {
  const { data: recurrings, isLoading } = useRecurring();
  const saveRecurring = useSaveRecurring();
  const deleteRecurring = useDeleteRecurring();
  const [modalOpen, setModalOpen] = useState(false);
  const [editItem, setEditItem] = useState<Recurring | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Recurring | null>(null);
  const [page, setPage] = useState(1);
  const fin = useFin();

  const list = recurrings ?? [];
  const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageItems = list.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const toggleActive = async (r: Recurring) => {
    try {
      await saveRecurring.mutateAsync({
        id: r.id,
        type: r.type,
        amount: r.amount,
        description: r.description,
        notes: r.notes,
        categoryId: r.categoryId,
        accountId: r.accountId,
        toAccountId: r.toAccountId,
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
      toast.success(
        `Recurring removed. ${res.transactionsKept} posted ${
          deleteTarget.type === "TRANSFER" ? "transfer" : "transaction"
        }${res.transactionsKept === 1 ? "" : "s"} kept in your history.`
      );
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the recurring transaction.");
    }
  };

  const renderActions = (r: Recurring, compact: boolean) => {
    const btnClass = compact ? "h-6 w-6" : "h-7 w-7";
    const iconSize = compact ? 11 : 13;
    return (
      <>
        <Button
          variant="ghost"
          size="icon"
          className={btnClass}
          aria-label={r.isActive ? `Pause ${r.description}` : `Resume ${r.description}`}
          onClick={() => void toggleActive(r)}
          disabled={saveRecurring.isPending}
        >
          {r.isActive ? <Pause size={iconSize} /> : <Play size={iconSize} />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={btnClass}
          aria-label={`Edit ${r.description}`}
          onClick={() => { setEditItem(r); setModalOpen(true); }}
        >
          <Pencil size={iconSize} />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={cn(btnClass, "text-destructive hover:text-destructive")}
          aria-label={`Delete ${r.description}`}
          onClick={() => setDeleteTarget(r)}
        >
          <Trash2 size={iconSize} />
        </Button>
      </>
    );
  };

  return (
    <SectionCard
      icon={Repeat}
      title="Recurring Transactions"
      description="Automations that post on schedule"
      actions={
        <Button size="sm" variant="outline" className="max-sm:w-full" onClick={() => { setEditItem(null); setModalOpen(true); }}>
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
        <>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-1">
            {pageItems.map((r) => (
            <div key={r.id} className={cn(
              "flex min-w-0 flex-col justify-between rounded-xl border p-2.5 sm:p-3.5 group transition-colors",
              r.isActive ? "border-border/70 bg-card/60" : "border-border/50 bg-muted/25 opacity-75"
            )}>
              <div className="min-w-0">
                <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
                  <p className="min-w-0 truncate text-xs sm:text-sm font-semibold">{r.description}</p>
                  <span
                    className={cn(
                      "shrink-0 text-xs sm:text-sm font-bold finora-numeric",
                      r.type === "INCOME"
                        ? "text-income"
                        : r.type === "TRANSFER"
                          ? "text-primary"
                          : "text-expense"
                    )}
                  >
                    {r.type === "INCOME" ? "+" : r.type === "TRANSFER" ? "" : "−"}
                    {fin.money(r.amount)}
                  </span>
                </div>

                <div className="mt-1.5 sm:mt-2 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1 sm:gap-1.5">
                    {r.type === "TRANSFER" ? (
                      <Badge
                        variant="secondary"
                        className="rounded-full gap-1 bg-primary/12 text-primary border-primary/25 text-[0.6rem] sm:text-[0.62rem]"
                      >
                        <ArrowLeftRight size={9} /> Transfer
                      </Badge>
                    ) : (
                      r.category && <CategoryBadge category={r.category} />
                    )}
                    <Badge variant="secondary" className="rounded-full gap-1 bg-primary/10 text-primary border-primary/25 text-[0.6rem] sm:text-[0.62rem]">
                      <Repeat size={9} /> {FREQUENCY_LABELS[r.frequency]}
                    </Badge>
                    {r.type === "TRANSFER" && r.accountName && r.toAccountName ? (
                      <Badge
                        variant="secondary"
                        className="max-w-[180px] rounded-full gap-1 bg-muted/70 text-foreground/80 border-border text-[0.6rem] sm:text-[0.62rem]"
                        title={`${r.accountName} → ${r.toAccountName}`}
                      >
                        <Landmark size={9} className="shrink-0 text-muted-foreground" />
                        <span className="truncate">
                          {r.accountName} → {r.toAccountName}
                        </span>
                      </Badge>
                    ) : (
                      r.accountName && (
                        <Badge variant="secondary" className="max-w-[140px] rounded-full gap-1 bg-muted/70 text-foreground/80 border-border text-[0.6rem] sm:text-[0.62rem]">
                          <Landmark size={9} className="shrink-0 text-muted-foreground" />
                          <span className="truncate">{r.accountName}</span>
                        </Badge>
                      )
                    )}
                    {!r.isActive && (
                      <Badge variant="secondary" className="rounded-full bg-muted text-muted-foreground border-border text-[0.6rem] sm:text-[0.62rem]">
                        <Pause size={9} className="mr-0.5" /> Paused
                      </Badge>
                    )}
                  </div>
                  <div className="hidden sm:flex shrink-0 items-center gap-0.5 opacity-60 group-hover:opacity-100 transition-opacity">
                    {renderActions(r, false)}
                  </div>
                </div>
              </div>

              <div className="mt-2 sm:mt-2.5 flex items-center justify-between gap-1.5 border-t border-border/50 pt-1.5 sm:pt-2 text-[0.62rem] sm:text-[0.68rem] text-muted-foreground">
                <p className="flex min-w-0 items-center gap-1 truncate">
                  <CalendarClock size={10} className="shrink-0 sm:h-3 sm:w-3" />
                  {r.isActive ? (
                    <span className="truncate">
                      <span className="hidden sm:inline">Next: </span>
                      <span className="text-foreground font-medium">
                        <span className="sm:hidden">{formatDate(r.nextRunDate, "MMM dd")}</span>
                        <span className="hidden sm:inline">{formatDate(r.nextRunDate, "MMM dd, yyyy")}</span>
                      </span>
                    </span>
                  ) : (
                    <span className="truncate">
                      <span className="sm:hidden">Paused</span>
                      <span className="hidden sm:inline">Paused — resume to continue scheduling</span>
                    </span>
                  )}
                  {r.lastRunDate && (
                    <span className="hidden sm:inline truncate">· Last posted {formatDate(r.lastRunDate, "MMM dd, yyyy")}</span>
                  )}
                </p>
                <div className="flex sm:hidden shrink-0 items-center">
                  {renderActions(r, true)}
                </div>
              </div>
            </div>
          ))}
          </div>
          {totalPages > 1 && (
            <div className="mt-3 flex items-center justify-between border-t border-border/50 pt-3">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1 px-2.5 text-xs"
                onClick={() => setPage((p) => Math.max(1, Math.min(p, totalPages) - 1))}
                disabled={currentPage <= 1}
              >
                <ChevronLeft size={14} /> Prev
              </Button>
              <span className="text-xs text-muted-foreground finora-numeric">
                Page <span className="font-semibold text-foreground">{currentPage}</span> of {totalPages}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1 px-2.5 text-xs"
                onClick={() => setPage((p) => Math.min(totalPages, Math.min(p, totalPages) + 1))}
                disabled={currentPage >= totalPages}
              >
                Next <ChevronRight size={14} />
              </Button>
            </div>
          )}
        </>
      )}

      {modalOpen && <RecurringModal open={modalOpen} onOpenChange={setModalOpen} editRecurring={editItem} />}
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Remove "${deleteTarget?.description}"?`}
        description={
          deleteTarget?.type === "TRANSFER"
            ? "Future transfers stop. Transfers already posted stay in your history."
            : "Future postings stop. Transactions already posted stay in your ledger as history."
        }
        confirmLabel="Remove Recurring"
        onConfirm={() => void confirmDelete()}
        loading={deleteRecurring.isPending}
      />
    </SectionCard>
  );
}
