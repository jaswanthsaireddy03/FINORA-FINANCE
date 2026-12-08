"use client";

// Transactions module: the full ledger page — live filters (search, type,
// category, dates, amounts, sort), CSV import/export, details dialog and
// pagination. Reuses TransactionsTable / TransactionDetailsDialog / CsvImportModal.
//
// Mobile (<768px): search + type segmented control + a Filters bottom sheet
// (Drawer) replace the inline filter panel; the desktop panel is untouched.
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { toast } from "sonner";
import { useCategories, useTransactions } from "@/lib/hooks";
import { useFinoraStore } from "@/lib/store";
import { downloadFile } from "@/lib/api";
import { SectionCard, useFin } from "@/components/finora/shared";
import { TransactionsTable } from "@/components/finora/transactions-table";

const TransactionDetailsDialog = dynamic(
  () => import("@/components/finora/transaction-details-dialog").then((m) => m.TransactionDetailsDialog),
  { ssr: false }
);
const CsvImportModal = dynamic(
  () => import("@/components/finora/csv-import-modal").then((m) => m.CsvImportModal),
  { ssr: false }
);
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Drawer, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "@/components/ui/drawer";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import type { Transaction, TxFilters, TxType } from "@/lib/types";
import {
  ChevronLeft, ChevronRight, Download, Eraser, Plus, Receipt, Search, SlidersHorizontal, TrendingDown, TrendingUp,
  Upload, Wallet,
} from "lucide-react";

const PAGE_SIZE = 12;
const SEARCH_DEBOUNCE_MS = 350;

const SORT_OPTIONS = [
  { value: "date-desc", label: "Date ↓" },
  { value: "date-asc", label: "Date ↑" },
  { value: "amount-desc", label: "Amount ↓" },
  { value: "amount-asc", label: "Amount ↑" },
] as const;

type SortValue = (typeof SORT_OPTIONS)[number]["value"];
type ExportKind = "all" | "income" | "expense";

/** Empty or non-numeric → undefined (treated as "no filter"). */
function parseAmountInput(v: string): number | undefined {
  const cleaned = v.replace(/[^0-9.-]/g, "").trim();
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

export function TransactionsView() {
  const fin = useFin();

  // ---- filter state (all live; text inputs are debounced) ----
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [type, setType] = useState<TxType | "ALL">("ALL");
  const [categoryId, setCategoryId] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [minInput, setMinInput] = useState("");
  const [maxInput, setMaxInput] = useState("");
  const [minAmount, setMinAmount] = useState<number | undefined>(undefined);
  const [maxAmount, setMaxAmount] = useState<number | undefined>(undefined);
  const [sort, setSort] = useState<SortValue>("date-desc");
  const [page, setPage] = useState(1);

  const [viewTx, setViewTx] = useState<Transaction | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const ledgerTopRef = useRef<HTMLDivElement | null>(null);

  // Debounce the free-text inputs (search + amount range). Any change also
  // resets pagination — done inside the timer callback, not in the effect body.
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput.trim());
      setMinAmount(parseAmountInput(minInput));
      setMaxAmount(parseAmountInput(maxInput));
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [searchInput, minInput, maxInput]);

  const filters = useMemo<TxFilters>(() => {
    const [sortBy, order] = sort.split("-") as ["date" | "amount", "asc" | "desc"];
    return {
      search: search || undefined,
      type,
      categoryId: categoryId !== "all" ? categoryId : undefined,
      from: from || undefined,
      to: to || undefined,
      minAmount,
      maxAmount,
      sortBy,
      order,
      page,
      limit: PAGE_SIZE,
    };
  }, [search, type, categoryId, from, to, minAmount, maxAmount, sort, page]);

  const { data, isLoading } = useTransactions(filters);
  const { data: allCategories, isLoading: categoriesLoading } = useCategories();

  // Category options follow the active type filter.
  const categoryOptions = useMemo(
    () => (type === "ALL" ? (allCategories ?? []) : (allCategories ?? []).filter((c) => c.type === type)),
    [allCategories, type]
  );

  // Filter setters: every change also resets pagination. Changing the type
  // drops a category selection that no longer matches the new type.
  const changeType = (t: TxType | "ALL") => {
    setType(t);
    setPage(1);
    if (categoryId !== "all" && allCategories) {
      const stillValid = t === "ALL" || allCategories.some((c) => c.id === categoryId && c.type === t);
      if (!stillValid) setCategoryId("all");
    }
  };

  const changeCategory = (v: string) => {
    setCategoryId(v);
    setPage(1);
  };

  const changeFrom = (v: string) => {
    setFrom(v);
    setPage(1);
  };

  const changeTo = (v: string) => {
    setTo(v);
    setPage(1);
  };

  const changeSort = (v: SortValue) => {
    setSort(v);
    setPage(1);
  };

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (search) n++;
    if (type !== "ALL") n++;
    if (categoryId !== "all") n++;
    if (from) n++;
    if (to) n++;
    if (minAmount != null) n++;
    if (maxAmount != null) n++;
    return n;
  }, [search, type, categoryId, from, to, minAmount, maxAmount]);

  const hasActiveFilters = activeFilterCount > 0;

  const clearFilters = () => {
    setSearchInput("");
    setSearch("");
    setType("ALL");
    setCategoryId("all");
    setFrom("");
    setTo("");
    setMinInput("");
    setMaxInput("");
    setMinAmount(undefined);
    setMaxAmount(undefined);
    setSort("date-desc");
    setPage(1);
  };

  const exportCsv = (kind: ExportKind) => {
    const p = new URLSearchParams();
    p.set("type", kind);
    if (search) p.set("search", search);
    if (categoryId !== "all") p.set("categoryId", categoryId);
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    downloadFile(`/api/export?${p.toString()}`, "finora-transactions.csv");
    toast.success(
      kind === "all"
        ? "CSV export downloaded — all matching transactions."
        : kind === "income"
          ? "CSV export downloaded — income only."
          : "CSV export downloaded — expenses only."
    );
  };

  const goToPage = (p: number) => {
    setPage(p);
    ledgerTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const totals = data?.totals;
  const total = data?.total ?? 0;
  const pageCount = Math.max(data?.pageCount ?? 1, 1);

  return (
    <div className="space-y-3 sm:space-y-6">
      {/* ---- Totals for the current filter ---- */}
      <div className="space-y-2">
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <TotalsChip
            label="Income"
            icon={TrendingUp}
            loading={isLoading}
            value={totals ? fin.money(totals.income) : "—"}
            mobileValue={totals ? fin.money(totals.income, { decimals: 0 }) : "—"}
            valueClass="text-income"
            iconClass="bg-income/12 text-income border-income/25"
          />
          <TotalsChip
            label="Expenses"
            icon={TrendingDown}
            loading={isLoading}
            value={totals ? fin.money(totals.expense) : "—"}
            mobileValue={totals ? fin.money(totals.expense, { decimals: 0 }) : "—"}
            valueClass="text-expense"
            iconClass="bg-expense/12 text-expense border-expense/25"
          />
          <TotalsChip
            label="Net"
            icon={Wallet}
            loading={isLoading}
            value={totals ? fin.money(totals.net) : "—"}
            mobileValue={totals ? fin.money(totals.net, { decimals: 0 }) : "—"}
            valueClass={cn(
              totals && totals.net > 0 ? "text-income" : totals && totals.net < 0 ? "text-expense" : "text-foreground"
            )}
            iconClass="bg-primary/12 text-primary border-primary/25"
          />
        </div>
        <div className="text-xs text-muted-foreground">
          {isLoading ? (
            <Skeleton className="h-4 w-28" />
          ) : (
            <>
              <span className="font-semibold text-foreground finora-numeric">{total}</span>{" "}
              transaction{total === 1 ? "" : "s"}
              {hasActiveFilters ? " matching your filters" : " in your ledger"}
            </>
          )}
        </div>
      </div>

      {/* ---- Filters + ledger ---- */}
      <SectionCard
        icon={Receipt}
        title="Transaction Ledger"
        description="Search, filter and manage every income and expense"
        contentClassName="space-y-3.5 sm:space-y-5"
      >
        {/* Toolbar — mobile: search + type segmented + filters sheet trigger */}
        <div className="space-y-2.5 md:hidden">
          <div className="relative">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search description or notes…"
              className="h-11 pl-9"
              aria-label="Search transactions"
            />
          </div>
          <div className="flex items-center gap-2">
            <div className="grid flex-1 grid-cols-3 gap-1.5" role="group" aria-label="Filter by type">
              {(["ALL", "INCOME", "EXPENSE"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => changeType(t)}
                  aria-pressed={type === t}
                  className={cn(
                    "rounded-lg border py-2.5 text-xs font-medium transition-colors",
                    type === t
                      ? t === "INCOME"
                        ? "border-income/50 bg-income/12 text-income"
                        : t === "EXPENSE"
                          ? "border-expense/50 bg-expense/12 text-expense"
                          : "border-primary/50 bg-primary/12 text-primary"
                      : "border-border text-muted-foreground"
                  )}
                >
                  {t === "ALL" ? "All" : t === "INCOME" ? "Income" : "Expense"}
                </button>
              ))}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-[42px] shrink-0 gap-1.5 px-3.5"
              onClick={() => setFiltersOpen(true)}
              aria-label={`Open filters${activeFilterCount > 0 ? `, ${activeFilterCount} active` : ""}`}
            >
              <SlidersHorizontal size={15} />
              <span className="text-xs font-medium">Filters</span>
              {activeFilterCount > 0 && (
                <span className="ml-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1 text-[0.6rem] font-bold text-primary-foreground">
                  {activeFilterCount}
                </span>
              )}
            </Button>
          </div>
          <div className="grid grid-cols-[1fr_auto_auto] gap-2">
            <Button
              size="sm"
              className="h-9"
              onClick={() => useFinoraStore.getState().openTxModal()}
              aria-label="Add a new transaction"
            >
              <Plus size={15} className="mr-1" /> Add
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="h-9 px-3"
              onClick={() => setImportOpen(true)}
              aria-label="Import transactions from a CSV file"
            >
              <Upload size={15} />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" className="h-9 px-3" aria-label="Export transactions as CSV">
                  <Download size={15} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel>Export as CSV</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => exportCsv("all")}>
                  <Download size={14} /> Export All
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => exportCsv("income")}>
                  <Download size={14} /> Export Income Only
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => exportCsv("expense")}>
                  <Download size={14} /> Export Expenses Only
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Toolbar — md+: import/export/add row (unchanged) */}
        <div className="hidden md:flex flex-col gap-2 md:flex-row md:items-center md:justify-end">
          <div className="grid grid-cols-2 gap-2 md:flex md:items-center">
            <Button size="sm" variant="outline" onClick={() => setImportOpen(true)} aria-label="Import transactions from a CSV file">
              <Upload size={14} className="mr-1.5" />
              <span className="hidden sm:inline">Import CSV</span>
              <span className="sm:hidden">Import</span>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" aria-label="Export transactions as CSV">
                  <Download size={14} className="mr-1.5" />
                  <span className="hidden sm:inline">Export</span>
                  <span className="sm:hidden">Export</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel>Export as CSV</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => exportCsv("all")}>
                  <Download size={14} /> Export All
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => exportCsv("income")}>
                  <Download size={14} /> Export Income Only
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => exportCsv("expense")}>
                  <Download size={14} /> Export Expenses Only
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <Button
            size="sm"
            onClick={() => useFinoraStore.getState().openTxModal()}
            aria-label="Add a new transaction"
          >
            <Plus size={14} className="mr-1.5" />
            Add Transaction
          </Button>
        </div>

        {/* Filters — md+: inline panel (unchanged); mobile opens the Drawer below */}
        <div className="hidden md:block space-y-3.5 rounded-xl border border-border/60 bg-muted/20 p-3.5 sm:p-4">
          {/* Search + type */}
          <div className="flex flex-col gap-3 md:flex-row md:items-center">
            <div className="relative flex-1">
              <Search
                size={15}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search description or notes…"
                className="h-10 pl-9"
                aria-label="Search transactions"
              />
            </div>
            <div className="flex gap-1.5" role="group" aria-label="Filter by type">
              {(["ALL", "INCOME", "EXPENSE"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => changeType(t)}
                  aria-pressed={type === t}
                  className={cn(
                    "flex-1 rounded-lg border px-4 py-2.5 text-xs font-medium transition-colors md:flex-none",
                    type === t
                      ? t === "INCOME"
                        ? "border-income/50 bg-income/12 text-income"
                        : t === "EXPENSE"
                          ? "border-expense/50 bg-expense/12 text-expense"
                          : "border-primary/50 bg-primary/12 text-primary"
                      : "border-border text-muted-foreground hover:text-foreground hover:border-border/80"
                  )}
                >
                  {t === "ALL" ? "All" : t === "INCOME" ? "Income" : "Expense"}
                </button>
              ))}
            </div>
          </div>

          {/* Category / dates / sort */}
          <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            <div className="min-w-0">
              <Label htmlFor="txf-category" className="text-xs font-medium text-muted-foreground">Category</Label>
              {categoriesLoading ? (
                <Skeleton className="mt-1.5 h-10 w-full" />
              ) : (
                <Select value={categoryId} onValueChange={changeCategory}>
                  <SelectTrigger id="txf-category" className="mt-1.5 h-10 w-full">
                    <SelectValue placeholder="All Categories" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Categories</SelectItem>
                    {type === "ALL" && categoryOptions.length > 0 && <SelectSeparator />}
                    {categoryOptions.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name} <span className="text-muted-foreground">· {c.type === "INCOME" ? "Income" : "Expense"}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div>
              <Label htmlFor="txf-from" className="text-xs font-medium text-muted-foreground">From</Label>
              <Input
                id="txf-from"
                type="date"
                value={from}
                max={to || undefined}
                onChange={(e) => changeFrom(e.target.value)}
                className="mt-1.5 h-10"
                aria-label="Filter from date"
              />
            </div>
            <div>
              <Label htmlFor="txf-to" className="text-xs font-medium text-muted-foreground">To</Label>
              <Input
                id="txf-to"
                type="date"
                value={to}
                min={from || undefined}
                onChange={(e) => changeTo(e.target.value)}
                className="mt-1.5 h-10"
                aria-label="Filter to date"
              />
            </div>
            <div>
              <Label htmlFor="txf-sort" className="text-xs font-medium text-muted-foreground">Sort</Label>
              <Select value={sort} onValueChange={(v) => changeSort(v as SortValue)}>
                <SelectTrigger id="txf-sort" className="mt-1.5 h-10 w-full">
                  <SelectValue placeholder="Date ↓" />
                </SelectTrigger>
                <SelectContent>
                  {SORT_OPTIONS.map((s) => (
                    <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Amount range + clear */}
          <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_auto] xl:items-center">
            <div>
              <Label htmlFor="txf-min" className="text-xs font-medium text-muted-foreground">Min Amount</Label>
              <Input
                id="txf-min"
                inputMode="decimal"
                value={minInput}
                onChange={(e) => setMinInput(e.target.value)}
                placeholder="0.00"
                className="mt-1.5 h-10 finora-numeric"
                aria-label="Minimum amount filter"
              />
            </div>
            <div>
              <Label htmlFor="txf-max" className="text-xs font-medium text-muted-foreground">Max Amount</Label>
              <Input
                id="txf-max"
                inputMode="decimal"
                value={maxInput}
                onChange={(e) => setMaxInput(e.target.value)}
                placeholder="Any"
                className="mt-1.5 h-10 finora-numeric"
                aria-label="Maximum amount filter"
              />
            </div>
            <div className="flex items-center gap-2 sm:col-span-2 xl:col-span-1 xl:justify-end xl:mt-5">
              {hasActiveFilters && (
                <>
                  <Badge variant="secondary" className="rounded-full bg-primary/12 text-primary border-primary/25 font-medium">
                    {activeFilterCount} active
                  </Badge>
                  <Button size="sm" variant="ghost" onClick={clearFilters} aria-label="Clear all active filters">
                    <Eraser size={14} className="mr-1.5" /> Clear filters
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Ledger */}
        <div ref={ledgerTopRef} className="scroll-mt-24">
          <TransactionsTable
            transactions={data?.transactions ?? []}
            loading={isLoading}
            onView={setViewTx}
            emptyTitle={hasActiveFilters ? "No transactions match these filters" : "No transactions yet"}
            emptyDescription={
              hasActiveFilters
                ? "Try widening the date range, clearing the search or removing a filter to see more of your ledger."
                : "Add your first income or expense to see your ledger come alive."
            }
            emptyAction={
              hasActiveFilters ? (
                <Button size="sm" variant="outline" onClick={clearFilters}>
                  <Eraser size={14} className="mr-1.5" /> Clear Filters
                </Button>
              ) : (
                <Button size="sm" onClick={() => useFinoraStore.getState().openTxModal()} className="font-medium">
                  <Plus size={14} className="mr-1.5" /> Add Transaction
                </Button>
              )
            }
          />
        </div>

        {/* Pagination */}
        {data && total > 0 && (
          <div className="flex flex-col-reverse items-center justify-between gap-3 border-t border-border/60 pt-4 sm:flex-row">
            <p className="text-xs text-muted-foreground">
              Page <span className="font-semibold text-foreground finora-numeric">{page}</span> of{" "}
              <span className="font-semibold text-foreground finora-numeric">{pageCount}</span> ·{" "}
              <span className="finora-numeric">{total}</span> total
            </p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1 || isLoading}
                onClick={() => goToPage(page - 1)}
                aria-label="Previous page"
              >
                <ChevronLeft size={14} className="mr-1" /> Prev
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= pageCount || isLoading}
                onClick={() => goToPage(page + 1)}
                aria-label="Next page"
              >
                Next <ChevronRight size={14} className="ml-1" />
              </Button>
            </div>
          </div>
        )}
      </SectionCard>

      {/* Mobile filter sheet — bottom Drawer with the full filter set.
          Every control is live: changing anything here refetches immediately. */}
      <Drawer open={filtersOpen} onOpenChange={setFiltersOpen}>
        <DrawerContent className="max-h-[88dvh]">
          <DrawerHeader className="pb-0">
            <DrawerTitle className="text-left text-base font-semibold">Filters</DrawerTitle>
            <DrawerDescription className="text-left text-xs">
              Results update live · {total} transaction{total === 1 ? "" : "s"} in view
            </DrawerDescription>
          </DrawerHeader>
          <div className="space-y-4 overflow-y-auto px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
            {hasActiveFilters && (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/25 bg-primary/10 px-3 py-2.5">
                <p className="text-xs font-medium text-primary">
                  {activeFilterCount} active filter{activeFilterCount === 1 ? "" : "s"}
                </p>
                <button
                  type="button"
                  onClick={clearFilters}
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary underline underline-offset-2"
                >
                  <Eraser size={12} /> Clear all
                </button>
              </div>
            )}

            <div>
              <Label htmlFor="txf-category-m" className="text-xs font-medium text-muted-foreground">Category</Label>
              {categoriesLoading ? (
                <Skeleton className="mt-1.5 h-11 w-full" />
              ) : (
                <Select value={categoryId} onValueChange={changeCategory}>
                  <SelectTrigger id="txf-category-m" className="mt-1.5 h-11 w-full">
                    <SelectValue placeholder="All Categories" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Categories</SelectItem>
                    {type === "ALL" && categoryOptions.length > 0 && <SelectSeparator />}
                    {categoryOptions.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name} <span className="text-muted-foreground">· {c.type === "INCOME" ? "Income" : "Expense"}</span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="txf-from-m" className="text-xs font-medium text-muted-foreground">From</Label>
                <Input
                  id="txf-from-m"
                  type="date"
                  value={from}
                  max={to || undefined}
                  onChange={(e) => changeFrom(e.target.value)}
                  className="mt-1.5 h-11"
                  aria-label="Filter from date"
                />
              </div>
              <div>
                <Label htmlFor="txf-to-m" className="text-xs font-medium text-muted-foreground">To</Label>
                <Input
                  id="txf-to-m"
                  type="date"
                  value={to}
                  min={from || undefined}
                  onChange={(e) => changeTo(e.target.value)}
                  className="mt-1.5 h-11"
                  aria-label="Filter to date"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="txf-sort-m" className="text-xs font-medium text-muted-foreground">Sort</Label>
              <Select value={sort} onValueChange={(v) => changeSort(v as SortValue)}>
                <SelectTrigger id="txf-sort-m" className="mt-1.5 h-11 w-full">
                  <SelectValue placeholder="Date ↓" />
                </SelectTrigger>
                <SelectContent>
                  {SORT_OPTIONS.map((s) => (
                    <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="txf-min-m" className="text-xs font-medium text-muted-foreground">Min Amount</Label>
                <Input
                  id="txf-min-m"
                  inputMode="decimal"
                  value={minInput}
                  onChange={(e) => setMinInput(e.target.value)}
                  placeholder="0.00"
                  className="mt-1.5 h-11 finora-numeric"
                  aria-label="Minimum amount filter"
                />
              </div>
              <div>
                <Label htmlFor="txf-max-m" className="text-xs font-medium text-muted-foreground">Max Amount</Label>
                <Input
                  id="txf-max-m"
                  inputMode="decimal"
                  value={maxInput}
                  onChange={(e) => setMaxInput(e.target.value)}
                  placeholder="Any"
                  className="mt-1.5 h-11 finora-numeric"
                  aria-label="Maximum amount filter"
                />
              </div>
            </div>

            <Button variant="outline" className="w-full" onClick={() => setFiltersOpen(false)}>
              Show {total} transaction{total === 1 ? "" : "s"}
            </Button>
          </div>
        </DrawerContent>
      </Drawer>

      {viewTx && (
        <TransactionDetailsDialog
          transaction={viewTx}
          open={!!viewTx}
          onOpenChange={(o) => !o && setViewTx(null)}
        />
      )}
      {importOpen && <CsvImportModal open={importOpen} onOpenChange={setImportOpen} />}
    </div>
  );
}

// ---------- compact totals chip ----------

function TotalsChip({
  label, icon: Icon, value, mobileValue, loading, valueClass, iconClass,
}: {
  label: string;
  icon: typeof TrendingUp;
  value: string;
  mobileValue?: string;
  loading: boolean;
  valueClass: string;
  iconClass: string;
}) {
  return (
    <div className="rounded-xl border border-border/60 bg-card/60 p-2.5 min-w-0 sm:p-3.5">
      <div className="flex items-center gap-1.5 min-w-0">
        <span className={cn("flex h-5 w-5 shrink-0 items-center justify-center rounded-md border", iconClass)}>
          <Icon size={11} aria-hidden="true" />
        </span>
        <p className="text-[0.62rem] sm:text-[0.65rem] font-medium uppercase tracking-wider text-muted-foreground truncate">{label}</p>
      </div>
      {loading ? (
        <Skeleton className="mt-2 h-6 w-20" />
      ) : (
        <p className={cn("mt-1.5 text-[0.82rem] font-bold finora-numeric truncate sm:text-base", valueClass)} title={value}>
          {mobileValue ? (
            <>
              <span className="sm:hidden">{mobileValue}</span>
              <span className="hidden sm:inline">{value}</span>
            </>
          ) : value}
        </p>
      )}
    </div>
  );
}
