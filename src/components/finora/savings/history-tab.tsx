"use client";

// Savings History (Module 1.C): filterable, searchable, sortable history with
// preset + custom ranges, account/type filters, desktop table / mobile cards,
// pagination, CSV export and day/week/month/year summaries.
import { useMemo, useState } from "react";
import { useAccounts, useSavingsEntries, savingsExportUrl } from "@/lib/hooks";
import type { SavingsActions } from "@/components/finora/savings/overview-tab";
import { downloadFile } from "@/lib/api";
import { EmptyState, SectionCard, useFin } from "@/components/finora/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDate, localTodayKey } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SavingsEntryFilters } from "@/lib/types";
import { ArrowDownLeft, ArrowUpRight, CalendarRange, Coins, Download, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useDeleteSavingsEntry } from "@/lib/hooks";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/finora/shared";

const PRESETS: { value: NonNullable<SavingsEntryFilters["preset"]>; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "thisWeek", label: "This Week" },
  { value: "thisMonth", label: "This Month" },
  { value: "lastMonth", label: "Last Month" },
  { value: "thisYear", label: "This Year" },
  { value: "all", label: "All Time" },
  { value: "custom", label: "Date Range" },
];

export function HistoryTab({ actions, cleared, onCleared }: { actions: SavingsActions; cleared?: boolean; onCleared?: () => void }) {
  const fin = useFin();
  const [filters, setFilters] = useState<SavingsEntryFilters>({ preset: "thisMonth", sortBy: "date", order: "desc", page: 1, limit: 10, search: "", type: "ALL", accountId: "" });
  const [searchInput, setSearchInput] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const deleteEntry = useDeleteSavingsEntry();
  const { data: accountsData } = useAccounts();

  const accounts = useMemo(() => accountsData?.accounts ?? [], [accountsData]);

  // Period summaries (light queries: totals are computed over the whole window
  // server-side, regardless of page size).
  const { data: todayData } = useSavingsEntries({ preset: "today", limit: 1 });
  const { data: weekData } = useSavingsEntries({ preset: "thisWeek", limit: 1 });
  const { data: monthData } = useSavingsEntries({ preset: "thisMonth", limit: 1 });
  const { data: yearData } = useSavingsEntries({ preset: "thisYear", limit: 1 });

  const { data, isLoading, isFetching } = useSavingsEntries(filters);
  const entries = useMemo(() => data?.entries ?? [], [data]);

  const applyFilters = (patch: Partial<SavingsEntryFilters>) => {
    setFilters((f) => ({ ...f, ...patch, page: patch.page ?? 1 }));
  };

  const onExport = () => {
    downloadFile(savingsExportUrl(filters), `finora-savings-${localTodayKey()}.csv`);
    toast.success("Savings history exported as CSV.");
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteEntry.mutateAsync(deleteTarget);
      toast.success("Savings entry deleted — all balances recalculated.");
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not delete the entry.");
    }
  };

  const periodSummaries = [
    { label: "Today", data: todayData },
    { label: "This Week", data: weekData },
    { label: "This Month", data: monthData },
    { label: "This Year", data: yearData },
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* ── Period summaries (daily / weekly / monthly / yearly) ── */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4">
        {periodSummaries.map((p) => (
          <div key={p.label} className="min-w-0 rounded-xl border border-border/70 bg-muted/20 p-3 sm:p-3.5">
            <p className="text-[0.65rem] font-medium uppercase tracking-wider text-muted-foreground">{p.label}</p>
            <p className={cn("mt-1 truncate text-base font-bold finora-numeric sm:mt-1.5", (p.data?.totals.net ?? 0) >= 0 ? "text-income" : "text-expense")}>
              {p.data ? `${p.data.totals.net >= 0 ? "+" : "−"}${fin.money(Math.abs(p.data.totals.net), { compact: true })}` : "…"}
            </p>
            <p className="mt-0.5 truncate text-[0.62rem] text-muted-foreground finora-numeric">
              {p.data ? `+${fin.money(p.data.totals.deposits, { compact: true })} / −${fin.money(p.data.totals.withdrawals, { compact: true })}` : ""}
            </p>
          </div>
        ))}
      </div>

      <SectionCard
        icon={Coins}
        title="Savings History"
        description={`${data?.total ?? 0} entries · +${fin.money(data?.totals.deposits ?? 0)} saved · −${fin.money(data?.totals.withdrawals ?? 0)} withdrawn`}
        actions={
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
            <Button size="sm" variant="outline" className="w-full sm:w-auto" onClick={onExport}><Download size={14} className="mr-1.5" /> CSV</Button>
            <Button size="sm" className="w-full sm:w-auto" onClick={() => actions.openEntryModal({ type: "DEPOSIT" })}><Plus size={14} className="mr-1.5" /> Add Savings</Button>
          </div>
        }
      >
        {/* ── Filters ── */}
        <div className="space-y-2.5 sm:space-y-3">
          {/* Preset chips — 2 balanced rows on mobile (4 top + 3 bottom), inline on desktop */}
          <div className="grid grid-cols-12 gap-1.5 sm:flex sm:flex-wrap" role="tablist" aria-label="Date range">
            {PRESETS.map((p, i) => (
              <button
                key={p.value}
                type="button"
                role="tab"
                aria-selected={filters.preset === p.value}
                onClick={() => applyFilters({ preset: p.value })}
                className={cn(
                  "truncate whitespace-nowrap rounded-full border px-2 py-1.5 text-center text-[0.7rem] font-medium transition-colors sm:px-3 sm:text-xs",
                  i < 4 ? "col-span-3" : "col-span-4",
                  filters.preset === p.value
                    ? "border-primary/50 bg-primary/12 text-primary"
                    : "border-border text-muted-foreground hover:border-primary/30 hover:text-foreground"
                )}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Custom range + selects + search */}
          <div className="grid grid-cols-2 gap-2 sm:gap-2.5 lg:grid-cols-4">
            {filters.preset === "custom" && (
              <div className="col-span-2 grid grid-cols-2 gap-2 lg:col-span-2">
                <div>
                  <span className="mb-1 block text-[0.65rem] font-medium text-muted-foreground">From date</span>
                  <Input type="date" aria-label="From date" value={filters.from ?? ""} onChange={(e) => applyFilters({ from: e.target.value })} className="h-9 text-xs" />
                </div>
                <div>
                  <span className="mb-1 block text-[0.65rem] font-medium text-muted-foreground">To date</span>
                  <Input type="date" aria-label="To date" value={filters.to ?? ""} onChange={(e) => applyFilters({ to: e.target.value })} className="h-9 text-xs" />
                </div>
              </div>
            )}
            <Select value={filters.accountId || "all"} onValueChange={(v) => applyFilters({ accountId: v === "all" ? "" : v })}>
              <SelectTrigger className="h-9 w-full text-xs" aria-label="Filter by account"><SelectValue placeholder="All accounts" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All accounts</SelectItem>
                {accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={filters.type ?? "ALL"} onValueChange={(v) => applyFilters({ type: v as SavingsEntryFilters["type"] })}>
              <SelectTrigger className="h-9 w-full text-xs" aria-label="Filter by type"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All types</SelectItem>
                <SelectItem value="DEPOSIT">Deposits only</SelectItem>
                <SelectItem value="WITHDRAWAL">Withdrawals only</SelectItem>
              </SelectContent>
            </Select>
            <div className="relative col-span-2 lg:col-span-2">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
              <Input
                placeholder="Search description or notes…"
                className="h-9 pl-9 text-xs"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") applyFilters({ search: searchInput.trim() || undefined });
                }}
                onBlur={() => {
                  if ((filters.search ?? "") !== searchInput.trim()) applyFilters({ search: searchInput.trim() || undefined });
                }}
              />
            </div>
          </div>

          {/* Sort toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <div className="flex items-center gap-1.5">
              <CalendarRange size={13} />
              <span>Sort:</span>
              <button type="button" className={cn("rounded-md px-2 py-1 font-medium transition-colors", filters.sortBy === "date" ? "bg-primary/12 text-primary" : "hover:text-foreground")} onClick={() => applyFilters({ sortBy: "date" })}>
                Date
              </button>
              <button type="button" className={cn("rounded-md px-2 py-1 font-medium transition-colors", filters.sortBy === "amount" ? "bg-primary/12 text-primary" : "hover:text-foreground")} onClick={() => applyFilters({ sortBy: "amount" })}>
                Amount
              </button>
            </div>
            <div className="flex items-center gap-2">
              {isFetching && <span className="text-[0.65rem]">updating…</span>}
              <button
                type="button"
                className="rounded-md px-2 py-1 font-medium transition-colors hover:text-foreground"
                onClick={() => applyFilters({ order: filters.order === "desc" ? "asc" : "desc" })}
                aria-label="Toggle sort order"
              >
                {filters.order === "desc" ? "↓ High→Low" : "↑ Low→High"}
              </button>
            </div>
          </div>
        </div>

        {/* ── Entries: desktop table / mobile cards ── */}
        <div className="mt-4">
          {isLoading ? (
            <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}</div>
          ) : entries.length === 0 ? (
            cleared ? (
              <EmptyState
                icon={Coins}
                title="No savings transactions found"
                description="Start adding your savings."
                action={<Button size="sm" onClick={() => actions.openEntryModal({ type: "DEPOSIT" })}><Plus size={14} className="mr-1.5" /> Add Savings</Button>}
              />
            ) : (
              <EmptyState
                icon={Coins}
                title="No savings entries found"
                description="Try a wider date range, or record your first savings deposit."
                action={<Button size="sm" onClick={() => actions.openEntryModal({ type: "DEPOSIT" })}><Plus size={14} className="mr-1.5" /> Add Savings</Button>}
              />
            )
          ) : (
            <>
              {/* Desktop table */}
              <table className="hidden w-full text-sm md:table">
                <thead>
                  <tr className="border-b border-border/70 text-left text-[0.68rem] uppercase tracking-wider text-muted-foreground">
                    <th className="py-2.5 pr-3 font-medium">Date</th>
                    <th className="py-2.5 pr-3 font-medium">Description</th>
                    <th className="py-2.5 pr-3 font-medium">Bank Account</th>
                    <th className="py-2.5 pr-3 text-right font-medium">Amount Added</th>
                    <th className="py-2.5 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {entries.map((e) => (
                    <tr key={e.id} className="transition-colors hover:bg-muted/30">
                      <td className="py-3 pr-3 whitespace-nowrap text-muted-foreground">{formatDate(e.date, "MMM dd, yyyy")}</td>
                      <td className="max-w-[260px] py-3 pr-3">
                        <p className="truncate font-medium">{e.description}</p>
                        {e.sourceType === "INTERNAL" && e.counterName && (
                          <p className="mt-0.5 truncate text-[0.65rem] text-muted-foreground">Internal · {e.counterName}</p>
                        )}
                      </td>
                      <td className="py-3 pr-3">
                        <span className="inline-flex items-center gap-1.5 text-xs">
                          <span className={cn("h-1.5 w-1.5 rounded-full", e.account.name ? "bg-primary" : "")} aria-hidden="true" />
                          {e.account.name}
                        </span>
                      </td>
                      <td className={cn("py-3 pr-3 text-right font-semibold finora-numeric whitespace-nowrap", e.type === "DEPOSIT" ? "text-income" : "text-expense")}>
                        {e.type === "DEPOSIT" ? "+" : "−"}{fin.money(e.amount)}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex gap-0.5">
                          <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={`Edit ${e.description}`} onClick={() => actions.openEntryModal({ edit: e })}>
                            <Pencil size={13} />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive hover:text-destructive" aria-label={`Delete ${e.description}`} onClick={() => setDeleteTarget(e.id)}>
                            <Trash2 size={13} />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Mobile cards */}
              <div className="space-y-2 md:hidden">
                {entries.map((e) => (
                  <div key={e.id} className="rounded-xl border border-border/70 bg-card p-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", e.type === "DEPOSIT" ? "bg-savings/12 text-savings" : "bg-expense/12 text-expense")}>
                          {e.type === "DEPOSIT" ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{e.description}</p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {e.account.name} · {formatDate(e.date, "MMM dd, yyyy")}
                          </p>
                        </div>
                      </div>
                      <p className={cn("shrink-0 text-sm font-semibold finora-numeric", e.type === "DEPOSIT" ? "text-income" : "text-expense")}>
                        {e.type === "DEPOSIT" ? "+" : "−"}{fin.money(e.amount)}
                      </p>
                    </div>
                    {e.sourceType === "INTERNAL" && e.counterName && (
                      <p className="mt-1.5 text-[0.65rem] text-muted-foreground">Internal transfer · {e.counterName}</p>
                    )}
                    <div className="mt-2 flex justify-end gap-1 border-t border-border/60 pt-2">
                      <Button size="sm" variant="ghost" className="h-7 px-2.5 text-xs" onClick={() => actions.openEntryModal({ edit: e })}>
                        <Pencil size={13} className="mr-1" /> Edit
                      </Button>
                      <Button size="sm" variant="ghost" className="h-7 px-2.5 text-xs text-destructive hover:text-destructive" onClick={() => setDeleteTarget(e.id)}>
                        <Trash2 size={13} className="mr-1" /> Delete
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Pagination */}
              {(data?.pageCount ?? 1) > 1 && (
                <div className="mt-4 flex items-center justify-between gap-3">
                  <p className="text-xs text-muted-foreground">Page {data?.page} of {data?.pageCount} · {data?.total} entries</p>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" disabled={(data?.page ?? 1) <= 1 || isFetching} onClick={() => applyFilters({ page: (filters.page ?? 1) - 1 })}>
                      Previous
                    </Button>
                    <Button size="sm" variant="outline" disabled={(data?.page ?? 1) >= (data?.pageCount ?? 1) || isFetching} onClick={() => applyFilters({ page: (filters.page ?? 1) + 1 })}>
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </SectionCard>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Delete this savings entry?"
        description="Balances and analytics recalculate automatically. This cannot be undone."
        confirmLabel="Delete Entry"
        onConfirm={() => void confirmDelete()}
        loading={deleteEntry.isPending}
      />
    </div>
  );
}
