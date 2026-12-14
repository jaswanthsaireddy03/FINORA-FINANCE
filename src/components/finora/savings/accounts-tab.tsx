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
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ACCOUNT_TYPE_LABELS, ACCOUNT_PURPOSE_LABELS } from "@/lib/constants";
import { formatDate, round2 } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { AccountTransferInfo, BankAccountInfo } from "@/lib/types";
import { ArrowRight, Eye, Landmark, MoreVertical, Pencil, PiggyBank, Plus, Trash2, Wallet } from "lucide-react";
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
  const combinedTotal = data?.totals.combined ?? 0;
  const savingsTotal = data?.totals.savings ?? 0;
  const remainingBalance = round2(combinedTotal - savingsTotal);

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
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <Button size="sm" variant="outline" className="w-full sm:w-auto" onClick={() => actions.openTransferModal()}><ArrowRight size={14} className="mr-1.5" /> Transfer</Button>
            <Button size="sm" className="w-full sm:w-auto" onClick={() => actions.openAccountModal()}><Plus size={14} className="mr-1.5" /> New Account</Button>
          </div>
        }
      >
        {isLoading ? (
          <Skeleton className="h-14 w-full sm:h-12" />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-border/60">
            <div className="min-w-0 sm:pr-5">
              <p className="truncate text-xl font-bold finora-numeric sm:text-2xl" title={fin.money(combinedTotal)}>
                {fin.money(combinedTotal)}
              </p>
              <p className="mt-0.5 truncate text-[0.7rem] text-muted-foreground sm:text-xs">Total across all accounts</p>
            </div>
            <div className="grid grid-cols-2 divide-x divide-border/60 border-t border-border/60 pt-3 sm:col-span-2 sm:divide-x sm:border-t-0 sm:pt-0">
              <div className="min-w-0 pr-3 sm:px-5">
                <p className="truncate text-base font-bold finora-numeric text-savings sm:text-2xl" title={fin.money(savingsTotal)}>
                  {fin.money(savingsTotal)}
                </p>
                <p className="mt-0.5 truncate text-[0.7rem] text-muted-foreground sm:text-xs">In savings accounts</p>
              </div>
              <div className="min-w-0 pl-3 sm:pl-5">
                <p
                  className={cn(
                    "truncate text-base font-bold finora-numeric sm:text-2xl",
                    remainingBalance < 0 ? "text-expense" : "text-primary"
                  )}
                  title={fin.money(remainingBalance)}
                >
                  {fin.money(remainingBalance)}
                </p>
                <p className="mt-0.5 truncate text-[0.7rem] text-muted-foreground sm:text-xs" title="Remaining balance apart from savings">
                  Remaining balance
                </p>
              </div>
            </div>
          </div>
        )}
      </SectionCard>

      {/* Account cards */}
      {isLoading ? (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-36 sm:h-44 rounded-xl" />)}</div>
      ) : accounts.length === 0 ? (
        <EmptyState
          icon={Landmark}
          title="No bank accounts tracked yet"
          description="Add your savings, salary and cash accounts — balances update automatically from your records. FINORA never asks for account numbers or PINs."
          action={<Button size="sm" onClick={() => actions.openAccountModal()}><Plus size={14} className="mr-1.5" /> Add Account</Button>}
        />
      ) : (
        <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-3">
          {accounts.map((a, i) => {
            const Icon = TYPE_ICONS[a.type] ?? Landmark;
            const isOddLast = accounts.length % 2 === 1 && i === accounts.length - 1;
            return (
              <div key={a.id} className={cn(
                "finora-card-glow flex min-w-0 flex-col justify-between rounded-xl border bg-card p-3 sm:p-4",
                isOddLast && "col-span-2 sm:col-span-1",
                a.status === "INACTIVE" ? "border-border/50 opacity-70" : "border-border/70"
              )}>
                <div>
                  <div className="flex items-start justify-between gap-1.5 sm:gap-2">
                    <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                      <span className={cn(
                        "flex h-7 w-7 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-lg border",
                        a.isSavings ? "bg-savings/12 text-savings border-savings/25" : "bg-primary/12 text-primary border-primary/25"
                      )}>
                        <Icon size={14} className="sm:h-4 sm:w-4" />
                      </span>
                      <div className={cn("min-w-0", !isOddLast && "hidden sm:block")}>
                        <p className="truncate text-xs sm:text-sm font-semibold">{a.name}</p>
                        <p className="truncate text-[0.62rem] sm:text-[0.68rem] text-muted-foreground">
                          {a.bankName || ACCOUNT_TYPE_LABELS[a.type]}{a.last4 ? ` · ••••${a.last4}` : ""}
                        </p>
                      </div>
                    </div>

                    {/* Desktop badges */}
                    <div className="hidden shrink-0 flex-col items-end gap-1 sm:flex">
                      {a.isSavings && <Badge className="rounded-full bg-savings/12 text-savings border-savings/25 text-[0.6rem]">Savings</Badge>}
                      {a.status === "INACTIVE" && <Badge variant="secondary" className="rounded-full text-[0.6rem]">Inactive</Badge>}
                    </div>

                    {/* Mobile kebab menu */}
                    <div className="sm:hidden">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground" aria-label={`Actions for ${a.name}`}>
                            <MoreVertical size={14} />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-36">
                          <DropdownMenuItem onClick={() => actions.openAccountDetail(a)}>
                            <Eye size={13} className="mr-2" /> Details
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => actions.openAccountModal(a)}>
                            <Pencil size={13} className="mr-2" /> Edit
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => (a.status === "ACTIVE" ? setDeactivateTarget({ id: a.id, name: a.name }) : void toggleStatus(a.id, true))}>
                            {a.status === "ACTIVE" ? "Deactivate" : "Reactivate"}
                          </DropdownMenuItem>
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteTarget(a)}>
                            <Trash2 size={13} className="mr-2" /> Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  {/* Mobile title + subtitle for 2-column paired cards */}
                  {!isOddLast && (
                    <button
                      type="button"
                      onClick={() => actions.openAccountDetail(a)}
                      className="mt-2 block w-full min-w-0 text-left sm:hidden"
                    >
                      <p className="truncate text-xs font-semibold">{a.name}</p>
                      <p className="truncate text-[0.62rem] text-muted-foreground">
                        {a.bankName || ACCOUNT_TYPE_LABELS[a.type]}{a.last4 ? ` · ••••${a.last4}` : ""}
                      </p>
                    </button>
                  )}

                  <div className={cn(
                    "mt-2 sm:mt-3",
                    isOddLast && "max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-3"
                  )}>
                    <p className={cn("truncate text-base sm:text-xl font-bold finora-numeric", a.balance < 0 && "text-destructive")} title={fin.money(a.balance)}>
                      {fin.money(a.balance)}
                    </p>
                    <p className="mt-0.5 truncate text-[0.6rem] sm:text-[0.65rem] text-muted-foreground">
                      <span className={cn(!isOddLast && "hidden sm:inline")}>{ACCOUNT_PURPOSE_LABELS[a.purpose]} · </span>
                      +{fin.money(a.credits, { compact: true, decimals: 0 })} / −{fin.money(a.debits, { compact: true, decimals: 0 })}
                    </p>
                  </div>

                  {a.minBalance != null && a.balance < a.minBalance && (
                    <p className="mt-2 rounded-lg bg-destructive/10 px-2 py-1 text-[0.6rem] font-medium text-destructive sm:px-2.5 sm:py-1.5 sm:text-[0.65rem]">
                      Min: {fin.money(a.minBalance, { decimals: 0 })}
                    </p>
                  )}
                </div>

                {/* Mobile compact footer */}
                <button
                  type="button"
                  onClick={() => actions.openAccountDetail(a)}
                  className="mt-2.5 flex w-full items-center justify-between border-t border-border/50 pt-1.5 text-[0.62rem] text-muted-foreground sm:hidden"
                >
                  <span className={cn("font-medium", a.isSavings ? "text-savings" : a.status === "INACTIVE" ? "text-muted-foreground" : "text-foreground/70")}>
                    {a.status === "INACTIVE" ? "Inactive" : a.isSavings ? "Savings" : ACCOUNT_PURPOSE_LABELS[a.purpose]}
                  </span>
                  <span className="font-medium text-primary">Details →</span>
                </button>

                {/* Desktop 2×2 button grid */}
                <div className="mt-auto hidden grid-cols-2 gap-1.5 border-t border-border/60 pt-3 sm:grid" style={{ marginTop: "auto" }}>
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
        actions={<Button size="sm" variant="outline" className="max-sm:w-full" onClick={() => actions.openTransferModal()}><Plus size={14} className="mr-1.5" /> New Transfer</Button>}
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
      className="flex w-full min-w-0 items-center gap-3 px-1 py-2.5 text-left transition-colors hover:bg-muted/40 disabled:opacity-60"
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
