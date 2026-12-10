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
import { downloadBlobExport } from "@/lib/api";
import { daysInMonth, localTodayKey, pad } from "@/lib/format";
import { SectionCard, useFin } from "@/components/finora/shared";
import { TransactionsTable } from "@/components/finora/transactions-table";
import { DatePickerField, LedgerCalendar } from "@/components/finora/date-picker-field";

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
  CalendarRange, ChevronLeft, ChevronRight, Download, Eraser, FileSpreadsheet, Loader2, Plus, Receipt, Search,
  SlidersHorizontal, TrendingDown, TrendingUp, Upload, Wallet, X,
} from "lucide-react";

const PAGE_SIZE = 12;
const SEARCH_DEBOUNCE_MS = 350;

type DatePreset = "all" | "today" | "thisWeek" | "thisMonth" | "lastMonth" | "thisYear" | "custom";

const DATE_PRESETS: { key: DatePreset; label: string }[] = [
  { key: "all", label: "All Dates" },
  { key: "today", label: "Today" },
  { key: "thisWeek", label: "This Week" },
  { key: "thisMonth", label: "This Month" },
  { key: "lastMonth", label: "Last Month" },
  { key: "thisYear", label: "This Year" },
  { key: "custom", label: "Custom" },
];

function formatLocalKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function resolveDatePresetRange(
  preset: Exclude<DatePreset, "all" | "custom">,
  firstDayOfWeek: number
): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const today = localTodayKey();

  switch (preset) {
    case "today":
      return { from: today, to: today };
    case "thisWeek": {
      const dow = (now.getDay() - firstDayOfWeek + 7) % 7;
      const start = new Date(y, now.getMonth(), now.getDate() - dow);
      const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
      return { from: formatLocalKey(start), to: formatLocalKey(end) };
    }
    case "thisMonth": {
      const ym = `${y}-${pad(m)}`;
      return { from: `${ym}-01`, to: `${ym}-${pad(daysInMonth(ym))}` };
    }
    case "lastMonth": {
      const prevY = m === 1 ? y - 1 : y;
      const prevM = m === 1 ? 12 : m - 1;
      const ym = `${prevY}-${pad(prevM)}`;
      return { from: `${ym}-01`, to: `${ym}-${pad(daysInMonth(ym))}` };
    }
    case "thisYear":
      return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
}

const SORT_OPTIONS = [
  { value: "date-desc", label: "Date ↓" },
  { value: "date-asc", label: "Date ↑" },
  { value: "amount-desc", label: "Amount ↓" },
  { value: "amount-asc", label: "Amount ↑" },
] as const;

type SortValue = (typeof SORT_OPTIONS)[number]["value"];
type ExportKind = "filtered" | "income" | "expense";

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
  const [showCustomDates, setShowCustomDates] = useState(false);
  const [drawerCalTarget, setDrawerCalTarget] = useState<"from" | "to" | null>(null);
  const [exporting, setExporting] = useState(false);
  const ledgerTopRef = useRef<HTMLDivElement | null>(null);
  const firstDayOfWeek = useFinoraStore((s) => s.settings)?.firstDayOfWeek ?? 1;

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
    if (v && to && v > to) setTo("");
    setPage(1);
  };

  const changeTo = (v: string) => {
    setTo(v);
    if (v && from && v < from) setFrom("");
    setPage(1);
  };

  const applyDatePreset = (preset: DatePreset) => {
    if (preset === "all") {
      setFrom("");
      setTo("");
      setShowCustomDates(false);
      setDrawerCalTarget(null);
      setPage(1);
      return;
    }
    if (preset === "custom") {
      setShowCustomDates((prev) => (from || to ? true : !prev));
      return;
    }
    const range = resolveDatePresetRange(preset, firstDayOfWeek);
    setFrom(range.from);
    setTo(range.to);
    setShowCustomDates(false);
    setDrawerCalTarget(null);
    setPage(1);
  };

  const activeDatePreset = useMemo<DatePreset>(() => {
    if (showCustomDates) return "custom";
    if (!from && !to) return "all";
    for (const p of ["today", "thisWeek", "thisMonth", "lastMonth", "thisYear"] as const) {
      const r = resolveDatePresetRange(p, firstDayOfWeek);
      if (r.from === from && r.to === to) return p;
    }
    return "custom";
  }, [showCustomDates, from, to, firstDayOfWeek]);

  const activeDateSummary = useMemo(() => {
    if (!from && !to) return "";
    if (from && to) {
      if (from === to) return fin.date(`${from}T00:00:00.000Z`);
      return `${fin.date(`${from}T00:00:00.000Z`)} – ${fin.date(`${to}T00:00:00.000Z`)}`;
    }
    if (from) return `From ${fin.date(`${from}T00:00:00.000Z`)}`;
    return `Through ${fin.date(`${to}T00:00:00.000Z`)}`;
  }, [from, to, fin]);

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
    setShowCustomDates(false);
    setDrawerCalTarget(null);
    setMinInput("");
    setMaxInput("");
    setMinAmount(undefined);
    setMaxAmount(undefined);
    setSort("date-desc");
    setPage(1);
  };

  const exportExcel = async (kind: ExportKind) => {
    if (exporting) return;
    setExporting(true);
    try {
      const [sortBy, order] = sort.split("-") as ["date" | "amount", "asc" | "desc"];
      const effectiveType =
        kind === "income"
          ? "income"
          : kind === "expense"
            ? "expense"
            : type === "ALL"
              ? "all"
              : type.toLowerCase();
      const p = new URLSearchParams();
      p.set("scope", "ledger");
      p.set("type", effectiveType);
      if (search) p.set("search", search);
      if (categoryId !== "all") p.set("categoryId", categoryId);
      if (from) p.set("from", from);
      if (to) p.set("to", to);
      if (minAmount != null) p.set("minAmount", String(minAmount));
      if (maxAmount != null) p.set("maxAmount", String(maxAmount));
      p.set("sortBy", sortBy);
      p.set("order", order);
      p.set("tzOffset", String(new Date().getTimezoneOffset()));

      await downloadBlobExport(`/api/export?${p.toString()}`, "finora-transaction-ledger.xlsx");
      toast.success(
        effectiveType === "all"
          ? "Excel ledger downloaded — all matching transactions."
          : effectiveType === "income"
            ? "Excel ledger downloaded — income transactions."
            : "Excel ledger downloaded — expense transactions."
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not generate the Excel export.");
    } finally {
      setExporting(false);
    }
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
          {/* Date filter directly in Transaction Ledger (mobile) — 2 balanced rows (4 top + 3 bottom) */}
          <div className="space-y-2">
            <div className="grid grid-cols-12 gap-1.5" role="group" aria-label="Filter by date">
              {DATE_PRESETS.map((p, i) => {
                const active = activeDatePreset === p.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    onClick={() => applyDatePreset(p.key)}
                    aria-pressed={active}
                    className={cn(
                      "inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-1.5 py-2 text-center text-[0.68rem] font-medium transition-colors",
                      i < 4 ? "col-span-3" : "col-span-4",
                      active
                        ? "border-primary/50 bg-primary/12 text-primary"
                        : "border-border text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {p.key === "custom" && <CalendarRange size={12} className="shrink-0" aria-hidden="true" />}
                    <span className="truncate">{p.label}</span>
                  </button>
                );
              })}
            </div>
            {(showCustomDates || activeDatePreset === "custom") && (
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-border/60 bg-muted/20 p-2.5">
                <div className="min-w-0">
                  <Label htmlFor="txl-from-m" className="text-[0.65rem] font-medium text-muted-foreground">From</Label>
                  <DatePickerField
                    id="txl-from-m"
                    value={from}
                    onChange={changeFrom}
                    placeholder="Start date"
                    ariaLabel="Ledger from date"
                    className="mt-1 h-9 text-xs"
                  />
                </div>
                <div className="min-w-0">
                  <Label htmlFor="txl-to-m" className="text-[0.65rem] font-medium text-muted-foreground">To</Label>
                  <DatePickerField
                    id="txl-to-m"
                    value={to}
                    onChange={changeTo}
                    placeholder="End date"
                    ariaLabel="Ledger to date"
                    className="mt-1 h-9 text-xs"
                  />
                </div>
              </div>
            )}
            {activeDateSummary && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary/8 px-2.5 py-1.5 text-[0.7rem]">
                <span className="flex items-center gap-1.5 font-medium text-primary truncate">
                  <CalendarRange size={12} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">{activeDateSummary}</span>
                </span>
                <button
                  type="button"
                  onClick={() => applyDatePreset("all")}
                  className="inline-flex shrink-0 items-center gap-0.5 font-medium text-primary/80 hover:text-primary"
                  aria-label="Clear date filter"
                >
                  <X size={12} /> Clear
                </button>
              </div>
            )}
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
                <Button size="sm" variant="outline" className="h-9 px-3" disabled={exporting} aria-label="Export transactions as Excel">
                  {exporting ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>Export as Excel (.xlsx)</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => void exportExcel("filtered")}>
                  <FileSpreadsheet size={14} /> {type === "ALL" ? "Export All Matching" : `Export Filtered (${type === "INCOME" ? "Income" : "Expenses"})`}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void exportExcel("income")}>
                  <FileSpreadsheet size={14} /> Export Income Only
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void exportExcel("expense")}>
                  <FileSpreadsheet size={14} /> Export Expenses Only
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
                <Button size="sm" variant="outline" disabled={exporting} aria-label="Export transactions as Excel">
                  {exporting ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : <Download size={14} className="mr-1.5" />}
                  <span>{exporting ? "Exporting…" : "Export"}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>Export as Excel (.xlsx)</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => void exportExcel("filtered")}>
                  <FileSpreadsheet size={14} /> {type === "ALL" ? "Export All Matching" : `Export Filtered (${type === "INCOME" ? "Income" : "Expenses"})`}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void exportExcel("income")}>
                  <FileSpreadsheet size={14} /> Export Income Only
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void exportExcel("expense")}>
                  <FileSpreadsheet size={14} /> Export Expenses Only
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

          {/* Quick date filter presets (desktop) */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick date filter">
            <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
              <CalendarRange size={13} aria-hidden="true" /> Date:
            </span>
            {DATE_PRESETS.filter((p) => p.key !== "custom").map((p) => {
              const active = activeDatePreset === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => applyDatePreset(p.key)}
                  aria-pressed={active}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                    active
                      ? "border-primary/50 bg-primary/12 text-primary"
                      : "border-border text-muted-foreground hover:border-border/80 hover:text-foreground"
                  )}
                >
                  {p.label}
                </button>
              );
            })}
            {activeDateSummary && (
              <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
                {activeDateSummary}
                <button
                  type="button"
                  onClick={() => applyDatePreset("all")}
                  aria-label="Clear date filter"
                  className="hover:text-primary/70"
                >
                  <X size={12} />
                </button>
              </span>
            )}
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
            <div className="min-w-0">
              <Label htmlFor="txf-from" className="text-xs font-medium text-muted-foreground">From</Label>
              <DatePickerField
                id="txf-from"
                value={from}
                onChange={changeFrom}
                placeholder="Start date"
                ariaLabel="Filter from date"
                className="mt-1.5 h-10"
              />
            </div>
            <div className="min-w-0">
              <Label htmlFor="txf-to" className="text-xs font-medium text-muted-foreground">To</Label>
              <DatePickerField
                id="txf-to"
                value={to}
                onChange={changeTo}
                placeholder="End date"
                ariaLabel="Filter to date"
                className="mt-1.5 h-10"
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
      <Drawer
        open={filtersOpen}
        onOpenChange={(o) => {
          setFiltersOpen(o);
          if (!o) setDrawerCalTarget(null);
        }}
        repositionInputs={false}
      >
        <DrawerContent className="max-h-[88dvh]">
          <DrawerHeader className="pb-0">
            <DrawerTitle className="text-left text-base font-semibold">Filters</DrawerTitle>
            <DrawerDescription className="text-left text-xs">
              Results update live · {total} transaction{total === 1 ? "" : "s"} in view
            </DrawerDescription>
          </DrawerHeader>
          <div data-vaul-no-drag="" className="space-y-4 overflow-y-auto px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-3">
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

            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">Date Range</span>
                {activeDateSummary && (
                  <button
                    type="button"
                    onClick={() => applyDatePreset("all")}
                    className="text-[0.7rem] font-medium text-primary underline underline-offset-2"
                  >
                    Clear dates
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Date range presets">
                {DATE_PRESETS.filter((p) => p.key !== "custom").map((p) => {
                  const active = activeDatePreset === p.key;
                  return (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => applyDatePreset(p.key)}
                      aria-pressed={active}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-[0.7rem] font-medium transition-colors",
                        active
                          ? "border-primary/50 bg-primary/12 text-primary"
                          : "border-border text-muted-foreground"
                      )}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="min-w-0">
                  <Label htmlFor="txf-from-m" className="text-xs font-medium text-muted-foreground">From</Label>
                  <DatePickerField
                    id="txf-from-m"
                    value={from}
                    onChange={changeFrom}
                    placeholder="Start date"
                    ariaLabel="Filter from date"
                    className="mt-1.5 h-11"
                    inlineMode={{
                      isOpen: drawerCalTarget === "from",
                      onToggle: () => setDrawerCalTarget((t) => (t === "from" ? null : "from")),
                    }}
                  />
                </div>
                <div className="min-w-0">
                  <Label htmlFor="txf-to-m" className="text-xs font-medium text-muted-foreground">To</Label>
                  <DatePickerField
                    id="txf-to-m"
                    value={to}
                    onChange={changeTo}
                    placeholder="End date"
                    ariaLabel="Filter to date"
                    className="mt-1.5 h-11"
                    inlineMode={{
                      isOpen: drawerCalTarget === "to",
                      onToggle: () => setDrawerCalTarget((t) => (t === "to" ? null : "to")),
                    }}
                  />
                </div>
              </div>
              {drawerCalTarget && (
                <div className="rounded-xl border border-border/80 bg-card shadow-sm">
                  <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
                    <span className="text-xs font-semibold text-foreground">
                      {drawerCalTarget === "from" ? "Select From date" : "Select To date"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDrawerCalTarget(null)}
                      className="text-xs font-medium text-primary"
                    >
                      Done
                    </button>
                  </div>
                  <LedgerCalendar
                    key={drawerCalTarget}
                    value={drawerCalTarget === "from" ? from : to}
                    onSelect={(v) => {
                      if (drawerCalTarget === "from") changeFrom(v);
                      else changeTo(v);
                    }}
                    onClose={() => setDrawerCalTarget(null)}
                  />
                </div>
              )}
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
