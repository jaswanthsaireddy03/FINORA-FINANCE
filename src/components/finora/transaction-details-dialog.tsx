"use client";

import type { Transaction } from "@/lib/types";
import { CategoryBadge, TxAmount, TxTypeBadge, useFin } from "@/components/finora/shared";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useFinoraStore } from "@/lib/store";
import { CalendarDays, CircleCheckBig, FileText, Landmark, NotebookPen, Pencil, Repeat2 } from "lucide-react";

function MetaTile({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof CalendarDays;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 rounded-xl border border-border/70 bg-muted/25 p-3">
      <p className="flex items-center gap-1.5 text-[0.65rem] font-medium uppercase tracking-wider text-muted-foreground">
        <Icon size={12} className="shrink-0 text-primary" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </p>
      <div className="mt-1.5 text-sm font-medium">{children}</div>
    </div>
  );
}

export function TransactionDetailsDialog({
  transaction,
  open,
  onOpenChange,
}: {
  transaction: Transaction | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const openTxModal = useFinoraStore((s) => s.openTxModal);
  const fin = useFin();
  if (!transaction) return null;
  const tx = transaction;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex w-full flex-col gap-0 overflow-hidden p-0 max-h-[90dvh] sm:max-w-md">
        <DialogHeader className="border-b border-border/70 px-5 pt-5 pb-4 pr-12 text-left">
          <DialogTitle className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate text-base font-semibold sm:text-lg">{tx.description}</span>
            <TxAmount type={tx.type} amount={tx.amount} className="shrink-0 text-base sm:text-lg" />
          </DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-2 pt-1.5">
            <TxTypeBadge type={tx.type} />
            {tx.recurringId && (
              <Badge variant="secondary" className="gap-1 rounded-full bg-primary/12 text-primary border-primary/25">
                <Repeat2 size={11} /> Recurring
              </Badge>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto overscroll-contain p-4 sm:p-5">
          <div className="grid grid-cols-2 gap-2.5">
            <MetaTile icon={CalendarDays} label="Date">
              <span className="finora-numeric text-xs sm:text-sm">{fin.date(tx.date)}</span>
            </MetaTile>
            <MetaTile icon={CalendarDays} label="Recorded">
              <span className="finora-numeric text-xs sm:text-sm">{fin.date(tx.createdAt)}</span>
            </MetaTile>
            <MetaTile icon={CircleCheckBig} label="Category">
              <CategoryBadge category={tx.category} size={13} />
            </MetaTile>
            <MetaTile icon={Landmark} label={tx.accountName ? "Account" : "Type"}>
              <span className="block truncate text-xs sm:text-sm">
                {tx.accountName || (tx.type === "INCOME" ? "Income" : "Expense")}
              </span>
            </MetaTile>
          </div>

          <div className="rounded-xl border border-border/70 bg-muted/25 p-3">
            <p className="flex items-center gap-1.5 text-[0.65rem] font-medium uppercase tracking-wider text-muted-foreground">
              <FileText size={12} className="shrink-0 text-primary" aria-hidden="true" />
              Description
            </p>
            <p className="mt-1 text-sm font-medium leading-snug break-words">{tx.description}</p>
          </div>

          {tx.notes ? (
            <div className="rounded-xl border border-border/70 bg-muted/25 p-3">
              <p className="flex items-center gap-1.5 text-[0.65rem] font-medium uppercase tracking-wider text-muted-foreground">
                <NotebookPen size={12} className="shrink-0 text-primary" aria-hidden="true" />
                Notes
              </p>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed break-words">{tx.notes}</p>
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2.5 border-t border-border/70 bg-background px-4 py-3.5 sm:px-5 max-md:pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
          <Button variant="outline" className="w-full" onClick={() => onOpenChange(false)}>
            Close
          </Button>
          <Button
            className="w-full font-semibold"
            onClick={() => {
              onOpenChange(false);
              openTxModal({ editTx: tx });
            }}
          >
            <Pencil size={14} className="mr-1.5" /> Edit
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
