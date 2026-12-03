"use client";

// Recent Savings Transactions (Savings tab · Overview): a read-only list of
// ONLY savings-sourced transactions — Expense and Income records with a
// savings-marked account selected as the source (the same classification the
// savings-balance rules use). Regular salary / groceries / shopping records
// never appear here; no records are created or duplicated.
//
// The table itself is the shared TransactionsTable component, so the desktop
// design (Date | Description | Category | Type | Amount | Action), the mobile
// card layout and the existing edit (transaction modal) + delete (confirm
// dialog) flows are pixel-identical to the rest of YOCA.
//
// Filters: description search (debounced, like the ledger), a date window
// (defaults to the month selected in the Savings tab header), an account
// filter when the user has multiple savings accounts, and pagination.
// Newest transactions first.
import { useEffect, useMemo, useState } from "react";
import { useAccounts, useSavingsTransactions } from "@/lib/hooks";
import { SectionCard, useFin } from "@/components/yoca/shared";
import { TransactionsTable } from "@/components/yoca/transactions-table";
import { TransactionDetailsDialog } from "@/components/yoca/transaction-details-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatMonth } from "@/lib/format";
import type { Transaction } from "@/lib/types";
import { ChevronLeft, ChevronRight, Receipt, Search, Wallet } from "lucide-react";

const PAGE_SIZE = 10;
const SEARCH_DEBOUNCE_MS = 350;

/** Inclusive YYYY-MM-DD bounds of a "YYYY-MM" month key. */
function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, "0")}` };
}

export function RecentSavingsTransactions({ month, cleared }: { month: string; cleared?: boolean }) {
  const fin = useFin();

  // ---- filter state (mirrors the ledger's live-filter pattern) ----
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  // Manual date edits are stored as an override for the month they were made
  // in — derived state, no effects. The Savings tab header's month navigation
  // drives the default window (same behaviour as the other Overview cards)
  // and drops the override when a different month is selected.
  const [rangeOverride, setRangeOverride] = useState<{ month: string; from: string; to: string } | null>(null);
  const [accountFilter, setAccountFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [viewTx, setViewTx] = useState<Transaction | null>(null);

  const monthWindow = useMemo(() => monthBounds(month), [month]);
  const from = rangeOverride?.month === month ? rangeOverride.from : monthWindow.from;
  const to = rangeOverride?.month === month ? rangeOverride.to : monthWindow.to;

  // Debounced free-text search — identical to the Transactions ledger.
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  // Savings accounts for the optional account filter (only meaningful when
  // the user keeps more than one savings account).
  const { data: accountsData } = useAccounts();
  const savingsAccounts = useMemo(
    () => (accountsData?.accounts ?? []).filter((a) => a.isSavings && a.status === "ACTIVE"),
    [accountsData]
  );

  const filters = useMemo(
    () => ({
      search: search || undefined,
      from: from || undefined,
      to: to || undefined,
      accountId: accountFilter !== "all" ? accountFilter : undefined,
      sortBy: "date" as const,
      order: "desc" as const, // newest first
      page,
      limit: PAGE_SIZE,
    }),
    [search, from, to, accountFilter, page]
  );

  const { data, isLoading } = useSavingsTransactions(filters);
  const transactions = useMemo(() => data?.transactions ?? [], [data]);
  const hasFilters = Boolean(search || from || to || accountFilter !== "all");

  const changeFrom = (v: string) => {
    setRangeOverride({ month, from: v, to });
    setPage(1);
  };
  const changeTo = (v: string) => {
    setRangeOverride({ month, from, to: v });
    setPage(1);
  };
  const changeAccount = (v: string) => {
    setAccountFilter(v);
    setPage(1);
  };

  const pageCount = data?.pageCount ?? 1;

  return (
    <SectionCard
      icon={Receipt}
      title="Recent Savings Transactions"
      description={`Expense & income with Savings as the source · ${formatMonth(month, true)}`}
    >
      {/* ── Filters: search, date window, savings account ── */}
      <div className="space-y-2.5">
        <div className="relative">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search savings transactions…"
            aria-label="Search savings transactions by description"
            className="pl-9"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="savtx-from" className="sr-only">From date</label>
            <Input id="savtx-from" type="date" value={from} onChange={(e) => changeFrom(e.target.value)} aria-label="From date" />
          </div>
          <div>
            <label htmlFor="savtx-to" className="sr-only">To date</label>
            <Input id="savtx-to" type="date" value={to} onChange={(e) => changeTo(e.target.value)} aria-label="To date" />
          </div>
        </div>
        {savingsAccounts.length > 1 && (
          <Select value={accountFilter} onValueChange={changeAccount}>
            <SelectTrigger aria-label="Filter by savings account" className="w-full">
              <SelectValue placeholder="All savings accounts" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                <span className="flex items-center gap-2">
                  <Wallet size={12} className="text-muted-foreground" /> All savings accounts
                </span>
              </SelectItem>
              {savingsAccounts.map((a) => (
                <SelectItem key={a.id} value={a.id}>
                  <span className="flex items-center gap-2">
                    <Wallet size={12} className="text-savings" />
                    <span className="truncate">{a.name}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {/* ── Filtered totals ── */}
      {data && data.total > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          {data.total} savings transaction{data.total === 1 ? "" : "s"} ·{" "}
          <span className="font-medium text-income yoca-numeric">+{fin.money(data.totals.income)}</span> income ·{" "}
          <span className="font-medium text-expense yoca-numeric">−{fin.money(data.totals.expense)}</span> expense
        </p>
      )}

      {/* ── The table: shared component → identical desktop table
          (Date | Description | Category | Type | Amount | Action) and mobile
          cards, with the existing edit/delete flows built in. ── */}
      <div className="mt-3">
        <TransactionsTable
          transactions={transactions}
          loading={isLoading}
          onView={setViewTx}
          emptyTitle="No savings transactions found."
          emptyDescription={
            cleared
              ? "Start adding your savings."
              : hasFilters
                ? "Try adjusting the search, dates or account filter."
                : "Transactions recorded with a savings account selected as their source — expense or income — will appear here."
          }
        />
      </div>

      {/* ── Pagination ── */}
      {pageCount > 1 && (
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/60 pt-3">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            aria-label="Previous page"
          >
            <ChevronLeft size={14} className="mr-1" /> Prev
          </Button>
          <p className="text-xs text-muted-foreground yoca-numeric">
            Page {data?.page ?? page} of {pageCount}
          </p>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= pageCount}
            onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
            aria-label="Next page"
          >
            Next <ChevronRight size={14} className="ml-1" />
          </Button>
        </div>
      )}

      {/* View details (existing read-only dialog, same as the ledger) */}
      <TransactionDetailsDialog
        transaction={viewTx}
        open={!!viewTx}
        onOpenChange={(o) => !o && setViewTx(null)}
      />
    </SectionCard>
  );
}
