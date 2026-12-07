"use client";

// Reusable transaction ledger table (desktop) + cards (mobile), with built-in
// delete confirmation. Used by the Dashboard and the Transactions module.
//
// Mobile card design: colored category chip + description/date on the left,
// colored amount on the right, and a kebab action menu (View / Edit / Delete)
// so the card stays clean while all actions remain one tap away.
import { useState } from "react";
import { toast } from "sonner";
import { useDeleteTransaction } from "@/lib/hooks";
import { useFinoraStore } from "@/lib/store";
import type { Transaction } from "@/lib/types";
import { formatDate } from "@/lib/format";
import { CategoryBadge, CategoryIcon, EmptyState, TxAmount, TxTypeBadge, ConfirmDialog, useFin } from "@/components/finora/shared";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Eye, MoreVertical, Pencil, Receipt, Trash2 } from "lucide-react";

export function TransactionsTable({
  transactions, loading, onView, emptyTitle = "No transactions yet", emptyDescription, emptyAction,
}: {
  transactions: Transaction[];
  loading?: boolean;
  onView?: (tx: Transaction) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
}) {
  const openTxModal = useFinoraStore((s) => s.openTxModal);
  const deleteTx = useDeleteTransaction();
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  const fin = useFin();

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteTx.mutateAsync(deleteTarget.id);
      toast.success("Transaction deleted — balances, budget and analytics recalculated.");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the transaction.");
    }
  };

  if (loading) {
    return (
      <div className="space-y-2.5">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="flex items-center gap-4 px-3">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="h-6 w-24 rounded-full" />
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-24" />
          </div>
        ))}
      </div>
    );
  }

  if (transactions.length === 0) {
    return (
      <EmptyState
        icon={Receipt}
        title={emptyTitle}
        description={emptyDescription ?? "Start by adding your first income or expense — the dashboard, budget and analytics will update instantly."}
        action={emptyAction ?? (
          <Button size="sm" onClick={() => openTxModal()} className="font-medium">
            Add Transaction
          </Button>
        )}
      />
    );
  }

  const actionBtns = (tx: Transaction) => (
    <div className="flex items-center justify-end gap-0.5">
      {onView && (
        <Button variant="ghost" size="icon" className="h-7.5 w-7.5" aria-label={`View ${tx.description}`} onClick={() => onView(tx)}>
          <Eye size={14} />
        </Button>
      )}
      <Button variant="ghost" size="icon" className="h-7.5 w-7.5" aria-label={`Edit ${tx.description}`} onClick={() => openTxModal({ editTx: tx })}>
        <Pencil size={14} />
      </Button>
      <Button variant="ghost" size="icon" className="h-7.5 w-7.5 text-destructive hover:text-destructive" aria-label={`Delete ${tx.description}`} onClick={() => setDeleteTarget(tx)}>
        <Trash2 size={14} />
      </Button>
    </div>
  );

  /** Mobile kebab menu for a transaction card — keeps the card clean while
   *  View / Edit / Delete stay one tap away. */
  const cardMenu = (tx: Transaction) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Actions for ${tx.description}`}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <MoreVertical size={16} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {onView && (
          <DropdownMenuItem onClick={() => onView(tx)}>
            <Eye size={14} /> View details
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => openTxModal({ editTx: tx })}>
          <Pencil size={14} /> Edit
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => setDeleteTarget(tx)}
          className="text-destructive focus:text-destructive"
        >
          <Trash2 size={14} /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <>
      {/* Desktop / tablet table */}
      <div className="hidden md:block overflow-x-auto rounded-lg border border-border/60">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-28 text-[0.7rem] uppercase tracking-wider">Date</TableHead>
              <TableHead className="text-[0.7rem] uppercase tracking-wider">Description</TableHead>
              <TableHead className="w-44 text-[0.7rem] uppercase tracking-wider">Category</TableHead>
              <TableHead className="w-24 text-[0.7rem] uppercase tracking-wider">Type</TableHead>
              <TableHead className="w-32 text-right text-[0.7rem] uppercase tracking-wider">Amount</TableHead>
              <TableHead className="w-28 text-right text-[0.7rem] uppercase tracking-wider">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {transactions.map((tx) => (
              <TableRow key={tx.id} className="group">
                <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{fin.date(tx.date)}</TableCell>
                <TableCell className="max-w-64">
                  <p className="text-sm font-medium truncate">{tx.description}</p>
                  {tx.notes && <p className="text-[0.68rem] text-muted-foreground truncate mt-0.5">{tx.notes}</p>}
                </TableCell>
                <TableCell><CategoryBadge category={tx.category} /></TableCell>
                <TableCell><TxTypeBadge type={tx.type} /></TableCell>
                <TableCell className="text-right"><TxAmount type={tx.type} amount={tx.amount} /></TableCell>
                <TableCell className="opacity-60 group-hover:opacity-100 transition-opacity">{actionBtns(tx)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Mobile cards — 2-column side-by-side grid */}
      <div className="grid grid-cols-2 gap-2.5 md:hidden">
        {transactions.map((tx) => {
          const color = tx.category.color ?? "#64748b";
          const cardBody = (
            <>
              <p className="line-clamp-2 text-xs font-semibold leading-snug">{tx.description}</p>
              <p className="mt-1 truncate text-[0.65rem] text-muted-foreground">
                {formatDate(tx.date, "MMM dd")} · {tx.category.name}
              </p>
            </>
          );
          return (
            <div key={tx.id} className="flex min-w-0 flex-col justify-between rounded-xl border border-border/70 bg-card/60 p-2.5 transition-colors active:bg-muted/40">
              <div>
                <div className="flex items-center justify-between gap-1">
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                    style={{ backgroundColor: `${color}1f`, color, borderColor: `${color}33` }}
                    aria-hidden="true"
                  >
                    <CategoryIcon category={tx.category} size={14} />
                  </span>
                  {cardMenu(tx)}
                </div>

                {onView ? (
                  <button
                    type="button"
                    onClick={() => onView(tx)}
                    aria-label={`View ${tx.description}`}
                    className="mt-1.5 block w-full min-w-0 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    {cardBody}
                  </button>
                ) : (
                  <div className="mt-1.5 min-w-0">{cardBody}</div>
                )}
              </div>

              <div className="mt-2 flex items-center justify-between gap-1 border-t border-border/50 pt-1.5">
                <TxAmount type={tx.type} amount={tx.amount} className="truncate text-xs" />
                <span
                  className={
                    tx.type === "INCOME"
                      ? "shrink-0 text-[0.55rem] font-semibold uppercase tracking-wider text-income/85"
                      : "shrink-0 text-[0.55rem] font-semibold uppercase tracking-wider text-expense/85"
                  }
                >
                  {tx.type === "INCOME" ? "IN" : "OUT"}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete this transaction?"
        description={`"${deleteTarget?.description}" (${deleteTarget ? fin.money(deleteTarget.amount) : ""}) will be permanently removed. All balances, budgets and reports will be recalculated.`}
        confirmLabel="Delete Transaction"
        onConfirm={() => void confirmDelete()}
        loading={deleteTx.isPending}
      />
    </>
  );
}

/** Left block of a mobile transaction card: colored category chip, description
 *  and date · category line. Shared by the tappable and static variants. */
function MobileTxCardInfo({ tx, fin }: { tx: Transaction; fin: ReturnType<typeof useFin> }) {
  const color = tx.category.color ?? "#64748b";
  return (
    <>
      <span
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border max-sm:h-8 max-sm:w-8"
        style={{ backgroundColor: `${color}1f`, color, borderColor: `${color}33` }}
        aria-hidden="true"
      >
        <CategoryIcon category={tx.category} size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[0.8rem] font-medium sm:text-sm">{tx.description}</span>
        <span className="mt-0.5 block truncate text-[0.6rem] text-muted-foreground sm:text-[0.68rem]">
          {fin.date(tx.date)} · {tx.category.name}
        </span>
      </span>
    </>
  );
}
