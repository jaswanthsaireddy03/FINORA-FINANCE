"use client";

// Bank Accounts tab (Module 2): combined balance, account cards with
// derived balances/credits/debits, transfer history and quick actions.
import { useMemo, useState } from "react";
import { useAccounts, useTransfers, useSaveAccount, useDeleteAccount } from "@/lib/hooks";
import { toast } from "sonner";
import { ConfirmDialog, EmptyState, SectionCard, useFin } from "@/components/finora/shared";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ACCOUNT_TYPE_LABELS, ACCOUNT_PURPOSE_LABELS } from "@/lib/constants";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AccountTransferInfo, BankAccountInfo } from "@/lib/types";
import { ArrowRight, Eye, Landmark, Pencil, PiggyBank, Plus, Trash2, Wallet } from "lucide-react";
import type { SavingsActions } from "@/components/finora/savings/overview-tab";

const TYPE_ICONS: Record<string, typeof Landmark> = {
  SAVINGS: PiggyBank,
  SALARY: Wallet,
  CURRENT: Landmark,
  CASH: Wallet,
  OTHER: Landmark,
};

export function AccountsTab({ actions }: { actions: SavingsActions }) {
  const fin = useFin();
  const { data, isLoading } = useAccounts();
  const { data: transfersData, isLoading: transfersLoading } = useTransfers({});
  const saveAccount = useSaveAccount();
  const deleteAccount = useDeleteAccount();
  const [deactivateTarget, setDeactivateTarget] = useState<{ id: string; name: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BankAccountInfo | null>(null);

  const accounts = useMemo(() => data?.accounts ?? [], [data]);
  const transfers = useMemo(() => (transfersData?.transfers ?? []).filter((t) => t.status === "COMPLETED").slice(0, 6), [transfersData]);

  const toggleStatus = async (id: string, active: boolean) => {
    const account = accounts.find((a) => a.id === id);
    if (!account) return;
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
        status: active ? "ACTIVE" : "INACTIVE",
      });
      toast.success(active ? `"${account.name}" reactivated.` : `"${account.name}" deactivated — history is preserved.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not update the account.");
    }
  };

  // Direct delete from the card. Accounts with linked records are protected by
  // the API (history is never destroyed) — those fall back to deactivation,
  // exactly like the delete flow inside the account modal.
  const handleDelete = async () => {
    if (!deleteTarget) return;
    const t = deleteTarget;
    try {
      await deleteAccount.mutateAsync({ id: t.id });
      toast.success(`Account "${t.name}" deleted — it had no linked records.`);
      setDeleteTarget(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg.includes("deactivate") || msg.toLowerCase().includes("history")) {
        try {
          await saveAccount.mutateAsync({
            id: t.id,
            name: t.name,
            bankName: t.bankName,
            type: t.type,
            last4: t.last4,
            openingBalance: t.openingBalance,
            purpose: t.purpose,
            minBalance: t.minBalance,
            allowOverdraft: t.allowOverdraft,
            status: "INACTIVE",
          });
          toast.info(`"${t.name}" has financial history, so it was deactivated instead — history stays intact.`);
          setDeleteTarget(null);
        } catch {
          toast.error("Could not remove the account. Please try again.");
        }
      } else {
        toast.error(msg || "Could not delete the account.");
      }
    }
  };

  return (
    <div className="space-y-5">
      {/* Combined balance across all tracked accounts */}
      <SectionCard
        icon={Landmark}
        title="Combined Balance"
        description={`${data?.totals.activeCount ?? 0} active · ${accounts.length} total tracked account${accounts.length === 1 ? "" : "s"}`}
        actions={
          <>
            <Button size="sm" variant="outline" onClick={() => actions.openTransferModal()}><ArrowRight size={14} className="mr-1.5" /> Transfer</Button>
            <Button size="sm" onClick={() => actions.openAccountModal()}><Plus size={14} className="mr-1.5" /> New Account</Button>
          </>
        }
      >
        {isLoading ? (
          <Skeleton className="h-10 w-44" />
        ) : (
          <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
            <div>
              <p className="text-2xl font-bold finora-numeric">{fin.money(data?.totals.combined ?? 0)}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Total across all accounts</p>
            </div>
            <div>
              <p className="text-lg font-bold finora-numeric text-savings">{fin.money(data?.totals.savings ?? 0)}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">In savings accounts</p>
            </div>
          </div>
        )}
      </SectionCard>

      {/* Account cards */}
      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-44 rounded-xl" />)}</div>
      ) : accounts.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="No bank accounts tracked yet"
          description="Add your savings, salary and cash accounts — balances update automatically from your records. FINORA never asks for account numbers or PINs."
          action={<Button size="sm" onClick={() => actions.openAccountModal()}><Plus size={14} className="mr-1.5" /> Add Account</Button>}
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {accounts.map((a) => {
            const Icon = TYPE_ICONS[a.type] ?? Landmark;
            return (
              <div key={a.id} className={cn(
                "finora-card-glow flex flex-col rounded-xl border bg-card p-4",
                a.status === "INACTIVE" ? "border-border/50 opacity-70" : "border-border/70"
              )}>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className={cn(
                      "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                      a.isSavings ? "bg-savings/12 text-savings border-savings/25" : "bg-primary/12 text-primary border-primary/25"
                    )}>
                      <Icon size={16} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{a.name}</p>
                      <p className="truncate text-[0.68rem] text-muted-foreground">
                        {a.bankName || ACCOUNT_TYPE_LABELS[a.type]}{a.last4 ? ` · ••••${a.last4}` : ""}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {a.isSavings && <Badge className="rounded-full bg-savings/12 text-savings border-savings/25 text-[0.6rem]">Savings</Badge>}
                    {a.status === "INACTIVE" && <Badge variant="secondary" className="rounded-full text-[0.6rem]">Inactive</Badge>}
                  </div>
                </div>

                <p className={cn("mt-3 text-xl font-bold finora-numeric", a.balance < 0 && "text-destructive")} title={fin.money(a.balance)}>
                  {fin.money(a.balance)}
                </p>
                <p className="mt-0.5 text-[0.65rem] text-muted-foreground">
                  {ACCOUNT_PURPOSE_LABELS[a.purpose]} · credits {fin.money(a.credits, { compact: true })} · debits {fin.money(a.debits, { compact: true })}
                </p>

                {a.minBalance != null && a.balance < a.minBalance && (
                  <p className="mt-2 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-[0.65rem] font-medium text-destructive">
                    Below minimum: {fin.money(a.minBalance)}
                  </p>
                )}

                {/* 2×2 button grid at every size: four actions never fit one row
                    * inside these cards, so equal-width cells look deliberate on
                    * both mobile and desktop instead of an uneven 3+1 wrap. */}
                <div className="mt-auto grid grid-cols-2 gap-1.5 border-t border-border/60 pt-3" style={{ marginTop: "auto" }}>
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => actions.openAccountDetail(a)}>
                    <Eye size={13} className="mr-1" /> Details
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => actions.openAccountModal(a)}>
                    <Pencil size={13} className="mr-1" /> Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs"
                    onClick={() => (a.status === "ACTIVE" ? setDeactivateTarget({ id: a.id, name: a.name }) : void toggleStatus(a.id, true))}
                  >
                    {a.status === "ACTIVE" ? "Deactivate" : "Reactivate"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                    onClick={() => setDeleteTarget(a)}
                    aria-label={`Delete ${a.name}`}
                  >
                    <Trash2 size={13} className="mr-1" /> Delete
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Recent transfers */}
      <SectionCard
        icon={ArrowRight}
        title="Recent Transfers"
        description="Internal moves — never income, never expenses"
        actions={<Button size="sm" variant="outline" onClick={() => actions.openTransferModal()}><Plus size={14} className="mr-1.5" /> New Transfer</Button>}
      >
        {transfersLoading ? (
          <div className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-12 rounded-lg" />)}</div>
        ) : transfers.length === 0 ? (
          <EmptyState
            icon={ArrowRight}
            title="No transfers yet"
            description="Move money between your accounts — e.g. salary account to savings. Total wealth stays unchanged."
          />
        ) : (
          <div className="divide-y divide-border/60">
            {transfers.map((t) => (
              <TransferRow key={t.id} transfer={t} onClick={() => actions.openTransferModal(t)} />
            ))}
          </div>
        )}
      </SectionCard>

      <ConfirmDialog
        open={!!deactivateTarget}
        onOpenChange={(o) => !o && setDeactivateTarget(null)}
        title={`Deactivate "${deactivateTarget?.name}"?`}
        description="The account and its history are kept for audit, but it's excluded from new records. Reactivate anytime."
        confirmLabel="Deactivate"
        destructive={false}
        onConfirm={() => {
          if (deactivateTarget) void toggleStatus(deactivateTarget.id, false);
          setDeactivateTarget(null);
        }}
        loading={saveAccount.isPending}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title={`Delete "${deleteTarget?.name}"?`}
        description="Accounts with existing records are deactivated instead of deleted, so financial history is never destroyed."
        confirmLabel="Delete Account"
        onConfirm={() => void handleDelete()}
        loading={deleteAccount.isPending || saveAccount.isPending}
      />
    </div>
  );
}

export function TransferRow({ transfer, onClick }: { transfer: AccountTransferInfo; onClick?: () => void }) {
  const fin = useFin();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={transfer.status === "CANCELLED"}
      className="flex w-full items-center gap-3 px-1 py-2.5 text-left transition-colors hover:bg-muted/40 disabled:opacity-60"
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary">
        <ArrowRight size={15} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{transfer.description}</span>
        <span className="mt-0.5 block truncate text-xs text-muted-foreground">
          {transfer.fromName} → {transfer.toName} · {formatDate(transfer.date)}
          {transfer.status === "CANCELLED" ? " · cancelled" : ""}
        </span>
      </span>
      <span className="shrink-0 text-sm font-semibold finora-numeric text-primary">{fin.money(transfer.amount)}</span>
    </button>
  );
}
