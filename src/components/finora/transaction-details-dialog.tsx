"use client";

import type { Transaction } from "@/lib/types";
import { CategoryBadge, TxAmount, TxTypeBadge, useFin } from "@/components/finora/shared";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useFinoraStore } from "@/lib/store";
import { CalendarDays, CircleCheckBig, FileText, NotebookPen, Pencil, Repeat2 } from "lucide-react";

function DetailRow({ icon: Icon, label, children }: { icon: typeof CalendarDays; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-3 border-b border-border/50 last:border-0">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground border border-border/60">
        <Icon size={14} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[0.68rem] uppercase tracking-wider text-muted-foreground">{label}</p>
        <div className="mt-0.5 text-sm">{children}</div>
      </div>
    </div>
  );
}

export function TransactionDetailsDialog({
  transaction, open, onOpenChange,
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
      <DialogContent className="max-w-md max-h-[92dvh] overflow-y-auto max-md:max-h-[94dvh]">
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between gap-3 pr-8">
            <span className="truncate">{tx.description}</span>
            <TxAmount type={tx.type} amount={tx.amount} />
          </DialogTitle>
          <DialogDescription className="flex items-center gap-2 flex-wrap pt-1">
            <TxTypeBadge type={tx.type} />
            {tx.recurringId && (
              <Badge variant="secondary" className="gap-1 rounded-full bg-primary/12 text-primary border-primary/25">
                <Repeat2 size={11} /> Recurring
              </Badge>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="mt-1">
          <DetailRow icon={CalendarDays} label="Date">{fin.date(tx.date)}</DetailRow>
          <DetailRow icon={CircleCheckBig} label="Category / Source"><CategoryBadge category={tx.category} /></DetailRow>
          <DetailRow icon={FileText} label="Description">{tx.description}</DetailRow>
          <DetailRow icon={NotebookPen} label="Notes">{tx.notes ? tx.notes : <span className="text-muted-foreground">—</span>}</DetailRow>
          <DetailRow icon={CalendarDays} label="Recorded">{fin.date(tx.createdAt)}</DetailRow>
        </div>

        <div className="flex justify-end gap-2 mt-2 max-md:pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <Button
            variant="outline"
            onClick={() => {
              onOpenChange(false);
              openTxModal({ editTx: tx });
            }}
          >
            <Pencil size={14} className="mr-1.5" /> Edit
          </Button>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Close</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
