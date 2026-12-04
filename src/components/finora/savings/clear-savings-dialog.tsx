"use client";

// Clear All Savings Data (Savings tab only — History sub-tab, danger zone).
//
// A deliberately isolated red "danger zone" block — visually separated from the
// normal teal actions — that opens a professional confirmation dialog:
//   · live preview of exactly how many savings transactions / records will go
//   · the standard warning message
//   · a type-to-confirm gate ("CLEAR SAVINGS") before the destructive button
//     unlocks
//   · an atomic server-side delete (single $transaction — either everything
//     savings-related goes or nothing does)
//
// Deletion scope is savings-only by construction: savings entries, savings-
// sourced transactions, savings goals + history and savings notifications.
// Bank accounts, transfers, bills, net-worth, regular income/expenses, budgets,
// profile and auth records are never touched.

import { useState } from "react";
import { useClearSavingsData, useSavingsClearPreview } from "@/lib/hooks";
import { ModalShell } from "@/components/finora/modal-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertCircle, ShieldCheck, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const CONFIRM_PHRASE = "CLEAR SAVINGS";

/** The isolated danger-zone block rendered at the bottom of the Savings
 *  History tab. `onCleared` fires once after a successful clear so the Savings
 *  tab can switch its empty states to the "start adding your savings" copy. */
export function ClearSavingsDataSection({ onCleared }: { onCleared?: () => void }) {
  const [open, setOpen] = useState(false);

  return (
    <section
      aria-label="Clear all savings data"
      className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 sm:p-5"
    >
      <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-destructive/30 bg-destructive/10 text-destructive">
            <Trash2 size={16} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-destructive">Clear All Savings Data</p>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Permanently remove your savings entries, savings-sourced transactions, savings goals and
              savings notifications. Bank accounts, regular income &amp; expenses, budgets and reports stay untouched.
            </p>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={() => setOpen(true)}
        >
          <Trash2 size={14} aria-hidden="true" /> Clear All Savings Data
        </Button>
      </div>

      <ClearSavingsDialog open={open} onOpenChange={setOpen} onCleared={onCleared} />
    </section>
  );
}

/** The confirmation dialog itself (also usable standalone). */
export function ClearSavingsDialog({
  open,
  onOpenChange,
  onCleared,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCleared?: () => void;
}) {
  const { data: preview, isLoading: previewLoading, isError: previewError } = useSavingsClearPreview(open);
  const clearMutation = useClearSavingsData();
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Event-handler-based reset (no effects): every close path — cancel, X,
  // escape, overlay, success — funnels through here, so a typed confirmation
  // or stale error can never survive into a later session of the dialog.
  const resetLocalState = () => {
    setConfirmText("");
    setError(null);
    clearMutation.reset();
  };

  const handleOpenChange = (o: boolean) => {
    if (clearMutation.isPending) return; // never close mid-delete
    if (!o) resetLocalState();
    onOpenChange(o);
  };

  const confirmed = confirmText.trim() === CONFIRM_PHRASE;
  const nothingToDelete = (preview?.totalRecords ?? 0) === 0;

  const onSubmit = async () => {
    if (!confirmed || clearMutation.isPending) return;
    setError(null);
    try {
      const result = await clearMutation.mutateAsync();
      toast.success("All savings data has been cleared successfully.");
      if (result.totalDeleted === 0) {
        toast.info("No savings records were found to delete.");
      }
      resetLocalState();
      onCleared?.();
      onOpenChange(false);
    } catch (err) {
      // Server rolled the transaction back — nothing was deleted.
      const message = err instanceof Error ? err.message : "Could not clear savings data. Your records were preserved.";
      setError(message);
      toast.error(message);
    }
  };

  return (
    <ModalShell
      open={open}
      onOpenChange={handleOpenChange}
      icon={<Trash2 size={16} aria-hidden="true" />}
      iconClassName="border-destructive/30 bg-destructive/12 text-destructive"
      title="Clear All Savings Data?"
      description="Are you sure you want to clear all your savings-related data? This action will permanently remove your savings transaction history and reset the corresponding savings records. This action cannot be undone."
      submitLabel="Clear All Savings"
      submitIcon={<Trash2 size={14} aria-hidden="true" />}
      submitVariant="destructive"
      pendingLabel="Clearing…"
      pending={clearMutation.isPending}
      submitDisabled={!confirmed || previewLoading || nothingToDelete}
      onSubmit={() => void onSubmit()}
      size="md"
    >
      <div className="space-y-4">
        {/* ── Deletion counts (live preview) ── */}
        {previewLoading ? (
          <div className="space-y-2 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ) : previewError ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/8 p-3.5 text-sm text-destructive">
            <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p>Could not load the deletion summary. Close this dialog and try again.</p>
          </div>
        ) : preview ? (
          <div className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-muted-foreground">Savings transactions to be deleted</p>
              <p className="finora-numeric text-sm font-bold text-destructive">{preview.savingsTransactions}</p>
            </div>
            <div className="h-px bg-destructive/15" aria-hidden="true" />
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs font-medium text-muted-foreground">Total savings-related records affected</p>
              <p className="finora-numeric text-sm font-bold text-destructive">{preview.totalRecords}</p>
            </div>
            <div className="h-px bg-border/60" aria-hidden="true" />
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
              <dt>Savings entries (deposits &amp; withdrawals)</dt>
              <dd className="finora-numeric text-right font-medium">{preview.savingsEntries}</dd>
              <dt>Transactions with a Savings source</dt>
              <dd className="finora-numeric text-right font-medium">{preview.savingsSourcedTransactions}</dd>
              <dt>Savings goals</dt>
              <dd className="finora-numeric text-right font-medium">{preview.goals}</dd>
              <dt>Goal history records</dt>
              <dd className="finora-numeric text-right font-medium">{preview.goalTransactions}</dd>
              <dt>Savings notifications</dt>
              <dd className="finora-numeric text-right font-medium">{preview.notifications}</dd>
            </dl>
            {nothingToDelete && (
              <p className="text-xs font-medium text-muted-foreground">
                No savings data found to clear — nothing will be deleted.
              </p>
            )}
          </div>
        ) : null}

        {/* ── What stays safe ── */}
        <div className="flex items-start gap-2.5 rounded-xl border border-primary/25 bg-primary/8 p-3.5">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
          <p className="text-xs leading-relaxed text-muted-foreground">
            Your bank accounts, regular income &amp; expenses, salary records, budgets, reports and profile are
            never affected — only savings-related data is removed.
          </p>
        </div>

        {/* ── Type-to-confirm gate ── */}
        <div className="space-y-1.5">
          <label htmlFor="clear-savings-confirm" className="text-xs font-medium">
            Type <span className="font-bold tracking-wide text-destructive">{CONFIRM_PHRASE}</span> to confirm
          </label>
          <Input
            id="clear-savings-confirm"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={CONFIRM_PHRASE}
            autoComplete="off"
            spellCheck={false}
            disabled={clearMutation.isPending}
            aria-required="true"
            className={cn(
              "finora-tracking-wide",
              confirmText.length > 0 && !confirmed && "border-destructive/50 focus-visible:ring-destructive/20"
            )}
            // Enter inside the input submits the form (enabled only when confirmed)
            onKeyDown={(e) => {
              if (e.key === "Enter" && confirmed && !clearMutation.isPending && !previewLoading && !nothingToDelete) {
                e.currentTarget.form?.requestSubmit();
              }
            }}
          />
          {confirmText.length > 0 && !confirmed && (
            <p className="text-[0.68rem] text-muted-foreground" role="status">
              The confirmation button unlocks once the phrase matches exactly.
            </p>
          )}
        </div>

        {/* ── Inline failure notice (records preserved) ── */}
        {error && (
          <div className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/8 p-3.5" role="alert">
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-destructive" aria-hidden="true" />
            <p className="text-xs leading-relaxed text-destructive">{error}</p>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
