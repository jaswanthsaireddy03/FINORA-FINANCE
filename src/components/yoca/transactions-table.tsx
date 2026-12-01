"use client";

// Reusable transaction ledger table (desktop) + cards (mobile), with built-in
// delete confirmation. Used by the Dashboard and the Transactions module.
import { useState } from "react";
import { toast } from "sonner";
import { useDeleteTransaction } from "@/lib/hooks";
import { useYocaStore } from "@/lib/store";
import type { Transaction } from "@/lib/types";
import { CategoryBadge, EmptyState, TxAmount, TxTypeBadge, ConfirmDialog, useFin } from "@/components/yoca/shared";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Eye, Pencil, Receipt, Trash2 } from "lucide-react";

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
  const openTxModal = useYocaStore((s) => s.openTxModal);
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

      {/* Mobile cards */}
      <div className="md:hidden space-y-2.5">
        {transactions.map((tx) => (
          <div key={tx.id} className="rounded-xl border border-border/70 bg-card/60 p-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium truncate">{tx.description}</p>
                <p className="text-[0.68rem] text-muted-foreground mt-0.5">{fin.date(tx.date)} · {tx.category.name}</p>
              </div>
              <TxAmount type={tx.type} amount={tx.amount} className="text-sm shrink-0" />
            </div>
            <div className="mt-2.5 flex items-center justify-between">
              <TxTypeBadge type={tx.type} />
              {actionBtns(tx)}
            </div>
          </div>
        ))}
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
