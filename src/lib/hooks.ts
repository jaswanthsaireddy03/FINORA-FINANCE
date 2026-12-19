// Data layer: TanStack Query hooks for every FINORA module.
// Mutations invalidate all finance-affected queries so dashboards, budgets,
// reports and notifications stay in sync automatically.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, newClientToken, queueOfflineTransaction, ApiError, QueuedOfflineError } from "@/lib/api";
import type {
  AccountDetailResponse, AccountTransferInfo, AccountsResponse, AppNotification,
  BudgetExpensesResponse, BudgetResponse, BudgetHistoryItem, CalendarResponse, Category, Goal, GoalTransaction,
  MonthlySummaryResponse, NetWorthItemInfo, NetWorthResponse, Recurring, RecurringBillInfo, RecurringType,
  ReportsResponse, ReportRangeKey, SavingsClearPreview, SavingsClearResult, SavingsEntry,
  SavingsEntryFilters, SavingsEntryListResponse, SavingsSummaryResponse, SpendingInsight, SummaryResponse, Transaction,
  TxFilters, TxListResponse, TxType, User, UserSettings, Frequency, CategoryBudgetInfo, AccountType, AccountPurpose, AccountStatus,
} from "@/lib/types";
import { localTodayKey } from "@/lib/format";

export const qk = {
  me: ["me"] as const,
  categories: (type?: string) => ["categories", type ?? "all"] as const,
  transactions: (f: TxFilters) => ["transactions", f] as const,
  summary: (month: string, today: string) => ["summary", month, today] as const,
  reports: (r: ReportRangeInput) => ["reports", r] as const,
  budget: (month: string) => ["budget", month] as const,
  budgetExpenses: (f: { month: string; search?: string; categoryId?: string; order?: string; page?: number; limit?: number }) =>
    ["budgetExpenses", f] as const,
  budgetHistory: ["budgetHistory"] as const,
  goals: ["goals"] as const,
  recurring: ["recurring"] as const,
  notifications: ["notifications"] as const,
  calendar: (month: string) => ["calendar", month] as const,
  monthlySummary: (month: string) => ["monthlySummary", month] as const,
  accounts: ["accounts"] as const,
  accountDetail: (id: string) => ["accountDetail", id] as const,
  transfers: (f: Record<string, string | undefined>) => ["transfers", f] as const,
  savingsSummary: (month: string) => ["savingsSummary", month] as const,
  savingsEntries: (f: SavingsEntryFilters) => ["savingsEntries", f] as const,
  savingsClearPreview: ["savingsClearPreview"] as const,
  goalTransactions: (goalId: string) => ["goalTransactions", goalId] as const,
  bills: ["bills"] as const,
  netWorth: ["netWorth"] as const,
  insights: ["insights"] as const,
};

// ---------- query param helpers ----------

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function filtersToParams(f: TxFilters): string {
  const p = new URLSearchParams();
  if (f.search) p.set("search", f.search);
  if (f.type && f.type !== "ALL") p.set("type", f.type);
  if (f.categoryId) p.set("categoryId", f.categoryId);
  if (f.from && DATE_KEY_RE.test(f.from)) p.set("from", f.from);
  if (f.to && DATE_KEY_RE.test(f.to)) p.set("to", f.to);
  if (f.minAmount != null && !Number.isNaN(f.minAmount)) p.set("minAmount", String(f.minAmount));
  if (f.maxAmount != null && !Number.isNaN(f.maxAmount)) p.set("maxAmount", String(f.maxAmount));
  p.set("sortBy", f.sortBy ?? "date");
  p.set("order", f.order ?? "desc");
  p.set("page", String(f.page ?? 1));
  p.set("limit", String(f.limit ?? 10));
  return p.toString();
}

export interface ReportRangeInput {
  key: ReportRangeKey;
  from?: string;
  to?: string;
}

function rangeToParams(r: ReportRangeInput): string {
  const p = new URLSearchParams();
  p.set("range", r.key);
  if (r.from) p.set("from", r.from);
  if (r.to) p.set("to", r.to);
  return p.toString();
}

// ---------- invalidation ----------

export function invalidateFinance(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: ["transactions"] });
  void qc.invalidateQueries({ queryKey: ["summary"] });
  void qc.invalidateQueries({ queryKey: ["reports"] });
  void qc.invalidateQueries({ queryKey: ["budget"] });
  void qc.invalidateQueries({ queryKey: ["budgetExpenses"] });
  void qc.invalidateQueries({ queryKey: ["budgetHistory"] });
  void qc.invalidateQueries({ queryKey: ["calendar"] });
  void qc.invalidateQueries({ queryKey: ["monthlySummary"] });
  void qc.invalidateQueries({ queryKey: ["notifications"] });
  void qc.invalidateQueries({ queryKey: ["me"] });
}

/** Invalidates every balance-derived query: call after ANY mutation that
 *  touches accounts, savings entries, transfers, bills or net-worth items. */
export function invalidateSavings(qc: QueryClient) {
  invalidateFinance(qc);
  void qc.invalidateQueries({ queryKey: ["accounts"] });
  void qc.invalidateQueries({ queryKey: ["accountDetail"] });
  void qc.invalidateQueries({ queryKey: ["transfers"] });
  void qc.invalidateQueries({ queryKey: ["savingsSummary"] });
  void qc.invalidateQueries({ queryKey: ["savingsEntries"] });
  void qc.invalidateQueries({ queryKey: ["netWorth"] });
  void qc.invalidateQueries({ queryKey: ["insights"] });
  void qc.invalidateQueries({ queryKey: ["goals"] });
  void qc.invalidateQueries({ queryKey: ["goalTransactions"] });
  void qc.invalidateQueries({ queryKey: ["bills"] });
}

type QueryClient = ReturnType<typeof useQueryClient>;

// ---------- session ----------

export async function fetchMe(): Promise<{ user: User | null; settings: UserSettings | null }> {
  return api<{ user: User | null; settings: UserSettings | null }>("/api/auth/me");
}

export function useMe(initialData?: { user: User | null; settings: UserSettings | null }) {
  return useQuery({
    queryKey: qk.me,
    queryFn: fetchMe,
    initialData,
    staleTime: 30_000,
  });
}

// ---------- categories ----------

export function useCategories(type?: TxType | "ALL") {
  return useQuery({
    queryKey: qk.categories(type),
    queryFn: () => api<Category[]>(`/api/categories${type ? `?type=${type}` : ""}`),
    staleTime: 5 * 60_000,
  });
}

export function useSaveCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id?: string; name: string; type: TxType; color: string }) =>
      api<Category>(input.id ? `/api/categories/${input.id}` : "/api/categories", {
        method: input.id ? "PUT" : "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["categories"] });
      invalidateFinance(qc);
    },
  });
}

export function useDeleteCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ reassigned: number }>(`/api/categories/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["categories"] });
      invalidateFinance(qc);
    },
  });
}

// ---------- transactions ----------

export function useTransactions(filters: TxFilters) {
  return useQuery({
    queryKey: qk.transactions(filters),
    queryFn: (ctx) => {
      const f = ctx.queryKey[1] as TxFilters;
      return api<TxListResponse>(`/api/transactions?${filtersToParams(f)}`);
    },
    placeholderData: (prev) => prev,
  });
}

export interface SaveTxInput {
  id?: string;
  type: TxType;
  amount: number;
  description: string;
  notes?: string;
  date: string; // YYYY-MM-DD
  categoryId: string;
  accountId?: string | null;
  clientToken?: string;
}

export function useSaveTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SaveTxInput): Promise<Transaction> => {
      const isEdit = Boolean(input.id);
      const body = { ...input, clientToken: input.clientToken ?? newClientToken() };
      try {
        return await api<Transaction>(isEdit ? `/api/transactions/${input.id}` : "/api/transactions", {
          method: isEdit ? "PUT" : "POST",
          body: JSON.stringify(body),
        });
      } catch (err) {
        // Network failure while creating → queue offline; server dedupes by clientToken on retry.
        if (!isEdit && !(err instanceof ApiError)) {
          queueOfflineTransaction(body);
          throw new QueuedOfflineError();
        }
        throw err;
      }
    },
    onSuccess: (_data, variables) => {
      // Targeted invalidations instead of reloading every unrelated module (me, bills, goals, netWorth, transfers).
      void qc.invalidateQueries({ queryKey: ["transactions"] });
      void qc.invalidateQueries({ queryKey: ["summary"] });
      void qc.invalidateQueries({ queryKey: ["reports"] });
      void qc.invalidateQueries({ queryKey: ["budget"] });
      void qc.invalidateQueries({ queryKey: ["budgetExpenses"] });
      void qc.invalidateQueries({ queryKey: ["budgetHistory"] });
      void qc.invalidateQueries({ queryKey: ["calendar"] });
      void qc.invalidateQueries({ queryKey: ["monthlySummary"] });
      void qc.invalidateQueries({ queryKey: ["notifications"] });

      if (variables.accountId || variables.id) {
        void qc.invalidateQueries({ queryKey: ["accounts"] });
        void qc.invalidateQueries({ queryKey: ["accountDetail"] });
        void qc.invalidateQueries({ queryKey: ["savingsSummary"] });
        void qc.invalidateQueries({ queryKey: ["savingsEntries"] });
        void qc.invalidateQueries({ queryKey: ["insights"] });
      }
    },
  });
}

export function useDeleteTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ id: string }>(`/api/transactions/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["transactions"] });
      void qc.invalidateQueries({ queryKey: ["summary"] });
      void qc.invalidateQueries({ queryKey: ["reports"] });
      void qc.invalidateQueries({ queryKey: ["budget"] });
      void qc.invalidateQueries({ queryKey: ["budgetExpenses"] });
      void qc.invalidateQueries({ queryKey: ["budgetHistory"] });
      void qc.invalidateQueries({ queryKey: ["calendar"] });
      void qc.invalidateQueries({ queryKey: ["monthlySummary"] });
      void qc.invalidateQueries({ queryKey: ["notifications"] });
      void qc.invalidateQueries({ queryKey: ["accounts"] });
      void qc.invalidateQueries({ queryKey: ["accountDetail"] });
      void qc.invalidateQueries({ queryKey: ["savingsSummary"] });
      void qc.invalidateQueries({ queryKey: ["savingsEntries"] });
      void qc.invalidateQueries({ queryKey: ["insights"] });
    },
  });
}

// ---------- summary / dashboard ----------

export function useSummary(month: string, today: string) {
  return useQuery({
    queryKey: qk.summary(month, today),
    queryFn: () => api<SummaryResponse>(`/api/summary?month=${month}&today=${today}`),
  });
}

// ---------- reports ----------

export function useReports(range: ReportRangeInput) {
  return useQuery({
    queryKey: qk.reports(range),
    queryFn: (ctx) => {
      const r = ctx.queryKey[1] as ReportRangeInput;
      return api<ReportsResponse>(`/api/reports?${rangeToParams(r)}`);
    },
  });
}

// ---------- budget ----------

export function useBudget(month: string) {
  const today = localTodayKey();
  return useQuery({
    queryKey: qk.budget(month),
    queryFn: () => api<BudgetResponse>(`/api/budgets?month=${month}&today=${today}`),
  });
}

export interface SaveBudgetInput {
  month: string;
  limit: number;
  description?: string | null;
  categoryBudgets: { categoryId: string; limit: number }[];
}

export function useSaveBudget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveBudgetInput) =>
      api<BudgetResponse>("/api/budgets", {
        method: "PUT",
        body: JSON.stringify({ ...input, today: localTodayKey() }),
      }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useBudgetExpenses(filters: {
  month: string;
  search?: string;
  categoryId?: string;
  order?: "asc" | "desc";
  page?: number;
  limit?: number;
}) {
  return useQuery({
    queryKey: qk.budgetExpenses(filters),
    queryFn: () => {
      const p = new URLSearchParams();
      p.set("month", filters.month);
      if (filters.search) p.set("search", filters.search);
      if (filters.categoryId) p.set("categoryId", filters.categoryId);
      if (filters.order) p.set("order", filters.order);
      if (filters.page) p.set("page", String(filters.page));
      if (filters.limit) p.set("limit", String(filters.limit));
      return api<BudgetExpensesResponse>(`/api/budgets/expenses?${p.toString()}`);
    },
    placeholderData: (prev) => prev,
  });
}

export function useBudgetHistory() {
  return useQuery({
    queryKey: qk.budgetHistory,
    queryFn: () => api<BudgetHistoryItem[]>("/api/budgets/history"),
  });
}

// ---------- goals ----------

export function useGoals() {
  return useQuery({ queryKey: qk.goals, queryFn: () => api<Goal[]>("/api/goals"), staleTime: 5 * 60_000 });
}

export interface SaveGoalInput {
  id?: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  targetDate?: string | null;
  description?: string | null;
  accountId?: string | null;
}

export function useSaveGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveGoalInput) =>
      api<Goal>(input.id ? `/api/goals/${input.id}` : "/api/goals", {
        method: input.id ? "PUT" : "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["goals"] });
      void qc.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function useDeleteGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ id: string }>(`/api/goals/${id}`, { method: "DELETE" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["goals"] }),
  });
}

// ---------- recurring ----------

export function useRecurring() {
  return useQuery({ queryKey: qk.recurring, queryFn: () => api<Recurring[]>("/api/recurring"), staleTime: 5 * 60_000 });
}

export interface SaveRecurringInput {
  id?: string;
  type: RecurringType;
  amount: number;
  description: string;
  notes?: string | null;
  categoryId?: string | null;
  accountId?: string | null;
  toAccountId?: string | null;
  frequency: Frequency;
  startDate: string;
  isActive?: boolean;
}

export function useSaveRecurring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveRecurringInput) =>
      api<Recurring>(input.id ? `/api/recurring/${input.id}` : "/api/recurring", {
        method: input.id ? "PUT" : "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["recurring"] });
      invalidateSavings(qc);
    },
  });
}

export function useDeleteRecurring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ id: string; transactionsKept: number }>(`/api/recurring/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["recurring"] });
      invalidateSavings(qc);
    },
  });
}

/** Processes due recurring transactions/transfers; returns number of new entries created. */
export function useProcessRecurring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ created: number; notified?: number }>("/api/recurring/process", { method: "POST" }),
    onSuccess: (res) => {
      if (res.created > 0) invalidateSavings(qc);
      else if (res.notified && res.notified > 0) void qc.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

// ---------- notifications ----------

export function useNotifications() {
  return useQuery({
    queryKey: qk.notifications,
    queryFn: () => api<{ notifications: AppNotification[]; unread: number }>("/api/notifications"),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
}

export function useMarkNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { ids?: string[]; all?: boolean }) =>
      api<{ ok: true }>("/api/notifications/read", { method: "POST", body: JSON.stringify(input) }),
    onMutate: async (input) => {
      await qc.cancelQueries({ queryKey: qk.notifications });
      const prev = qc.getQueryData<{ notifications: AppNotification[]; unread: number }>(qk.notifications);
      if (prev) {
        const idSet = input.ids ? new Set(input.ids) : null;
        const nextList = prev.notifications.map((n) =>
          input.all || (idSet && idSet.has(n.id)) ? { ...n, isRead: true } : n
        );
        const nextUnread = nextList.reduce((acc, n) => acc + (n.isRead ? 0 : 1), 0);
        qc.setQueryData(qk.notifications, { notifications: nextList, unread: nextUnread });
      }
      return { prev };
    },
    onError: (_err, _input, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.notifications, ctx.prev);
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: qk.notifications }),
  });
}

export function useClearNotifications() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ ok: true; deleted: number }>("/api/notifications", { method: "DELETE" }),
    onMutate: async () => {
      await qc.cancelQueries({ queryKey: qk.notifications });
      const prev = qc.getQueryData<{ notifications: AppNotification[]; unread: number }>(qk.notifications);
      qc.setQueryData(qk.notifications, { notifications: [], unread: 0 });
      return { prev };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(qk.notifications, ctx.prev);
    },
  });
}

// ---------- calendar ----------

export function useCalendar(month: string) {
  return useQuery({
    queryKey: qk.calendar(month),
    queryFn: () => api<CalendarResponse>(`/api/calendar?month=${month}`),
  });
}

// ---------- monthly summary ----------

export function useMonthlySummary(month: string) {
  return useQuery({
    queryKey: qk.monthlySummary(month),
    queryFn: () => api<MonthlySummaryResponse>(`/api/monthly-summary?month=${month}`),
  });
}

// ---------- settings / profile / auth ----------

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<UserSettings>) =>
      api<{ user: User; settings: UserSettings }>("/api/settings", { method: "PUT", body: JSON.stringify(input) }),
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useUpdateProfile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { name?: string; email?: string; avatarUrl?: string | null }) =>
      api<{ user: User }>("/api/profile", { method: "PUT", body: JSON.stringify(input) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) =>
      api<{ ok: true }>("/api/auth/change-password", { method: "POST", body: JSON.stringify(input) }),
  });
}

// ---------- CSV import ----------

export interface CsvRow {
  date: string;
  type: TxType;
  category: string;
  description: string;
  amount: number;
  notes?: string;
  clientToken: string;
}

export interface ImportPreviewRow {
  index: number;
  row: CsvRow;
  status: "valid" | "duplicate" | "error";
  message?: string;
  categoryId?: string;
  newCategory?: boolean;
}

export function useImportPreview() {
  return useMutation({
    mutationFn: (rows: CsvRow[]) =>
      api<{ rows: ImportPreviewRow[]; categories: Category[] }>("/api/import", {
        method: "POST",
        body: JSON.stringify({ rows, confirm: false }),
      }),
  });
}

export function useImportConfirm() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (rows: CsvRow[]) =>
      api<{ inserted: number; failed: number; errors: string[] }>("/api/import", {
        method: "POST",
        body: JSON.stringify({ rows, confirm: true }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["categories"] });
      invalidateFinance(qc);
    },
  });
}

// ---------- helpers shared by views ----------

export type { CategoryBudgetInfo };

// ---------- bank accounts (Module 2) ----------

export function useAccounts() {
  return useQuery({
    queryKey: qk.accounts,
    queryFn: () => api<AccountsResponse>("/api/accounts"),
    staleTime: 5 * 60_000,
  });
}

export interface SaveAccountInput {
  id?: string;
  name: string;
  bankName: string;
  type: AccountType;
  last4?: string | null;
  openingBalance: number;
  purpose: AccountPurpose;
  minBalance?: number | null;
  allowOverdraft?: boolean;
  status?: AccountStatus;
}

export function useSaveAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveAccountInput) =>
      api<AccountsResponse["accounts"][number]>(input.id ? `/api/accounts/${input.id}` : "/api/accounts", {
        method: input.id ? "PUT" : "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidateSavings(qc),
  });
}

export function useDeleteAccount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; fallbackDeactivate?: boolean }) =>
      api<{ id: string; deleted?: boolean; error?: string; suggestion?: string }>(`/api/accounts/${input.id}`, {
        method: "DELETE",
      }),
    onSuccess: () => invalidateSavings(qc),
  });
}

export function useAccountDetail(id: string | null) {
  return useQuery({
    queryKey: qk.accountDetail(id ?? "none"),
    queryFn: () => api<AccountDetailResponse>(`/api/accounts/${id}`),
    enabled: Boolean(id),
  });
}

// ---------- account transfers (Module 4) ----------

export function useTransfers(filters: { accountId?: string; from?: string; to?: string } = {}) {
  return useQuery({
    queryKey: qk.transfers(filters),
    queryFn: () => {
      const p = new URLSearchParams();
      if (filters.accountId) p.set("accountId", filters.accountId);
      if (filters.from) p.set("from", filters.from);
      if (filters.to) p.set("to", filters.to);
      return api<{ transfers: AccountTransferInfo[] }>(`/api/transfers?${p.toString()}`);
    },
  });
}

export interface SaveTransferInput {
  id?: string;
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  date: string;
  description: string;
  notes?: string | null;
}

export function useSaveTransfer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveTransferInput) =>
      api<AccountTransferInfo>(input.id ? `/api/transfers/${input.id}` : "/api/transfers", {
        method: input.id ? "PUT" : "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidateSavings(qc),
  });
}

export function useCancelTransfer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<AccountTransferInfo>(`/api/transfers/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateSavings(qc),
  });
}

// ---------- savings overview & history (Module 1) ----------

export function useSavingsSummary(month: string) {
  return useQuery({
    queryKey: qk.savingsSummary(month),
    queryFn: () => api<SavingsSummaryResponse>(`/api/savings/summary?month=${month}`),
  });
}

function savingsFiltersToParams(f: SavingsEntryFilters): string {
  const p = new URLSearchParams();
  if (f.search) p.set("search", f.search);
  if (f.accountId) p.set("accountId", f.accountId);
  if (f.type && f.type !== "ALL") p.set("type", f.type);
  if (f.preset) p.set("preset", f.preset);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  p.set("sortBy", f.sortBy ?? "date");
  p.set("order", f.order ?? "desc");
  p.set("page", String(f.page ?? 1));
  p.set("limit", String(f.limit ?? 10));
  return p.toString();
}

export function useSavingsEntries(filters: SavingsEntryFilters) {
  return useQuery({
    queryKey: qk.savingsEntries(filters),
    queryFn: (ctx) => {
      const f = ctx.queryKey[1] as SavingsEntryFilters;
      return api<SavingsEntryListResponse>(`/api/savings/entries?${savingsFiltersToParams(f)}`);
    },
    placeholderData: (prev) => prev,
  });
}

/** Builds the CSV export URL for the CURRENT savings-history filters. */
export function savingsExportUrl(filters: SavingsEntryFilters): string {
  return `/api/savings/export?${savingsFiltersToParams(filters)}`;
}

export interface SaveSavingsEntryInput {
  id?: string;
  accountId: string;
  type: "DEPOSIT" | "WITHDRAWAL";
  amount: number;
  date: string;
  description: string;
  notes?: string | null;
  counterAccountId?: string | null;
}

export function useSaveSavingsEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveSavingsEntryInput) =>
      api<SavingsEntry>(input.id ? `/api/savings/entries/${input.id}` : "/api/savings/entries", {
        method: input.id ? "PUT" : "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidateSavings(qc),
  });
}

export function useDeleteSavingsEntry() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ id: string }>(`/api/savings/entries/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateSavings(qc),
  });
}

// ---------- edit total savings (Savings Overview card) ----------

export interface SetTotalSavingsResult {
  previousTotalSavings: number;
  totalSavings: number;
  delta: number;
  accountId: string;
  accountName: string;
}

/** Sets the Total Savings figure (adjusts the target savings account's opening
 *  balance by the exact difference — no history records are created). */
export function useSetTotalSavings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { amount: number; accountId?: string }) =>
      api<SetTotalSavingsResult>("/api/savings/total", {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidateSavings(qc),
  });
}

// ---------- clear all savings data (Savings tab only) ----------

/** Preview of exactly what Clear All Savings Data would delete (counts only).
 *  Fetched live while the confirmation dialog is open. */
export function useSavingsClearPreview(open: boolean) {
  return useQuery({
    queryKey: qk.savingsClearPreview,
    queryFn: () => api<SavingsClearPreview>("/api/savings/clear"),
    enabled: open,
    staleTime: 0,
    gcTime: 0,
  });
}

/** Atomically deletes every savings-related record of the signed-in user
 *  (savings entries, savings-sourced transactions, goals + history, savings
 *  notifications). On success every finance query is invalidated so the
 *  Savings tab, balances and analytics refresh immediately. */
export function useClearSavingsData() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api<SavingsClearResult>("/api/savings/clear", {
        method: "POST",
        body: JSON.stringify({ confirm: "CLEAR SAVINGS" }),
      }),
    onSuccess: () => {
      invalidateSavings(qc);
      void qc.invalidateQueries({ queryKey: qk.savingsClearPreview });
    },
  });
}

// ---------- goal transactions (Module 5) ----------

export function useGoalTransactions(goalId: string | null) {
  return useQuery({
    queryKey: qk.goalTransactions(goalId ?? "none"),
    queryFn: () =>
      api<{ goal: { id: string; name: string; targetAmount: number; savedAmount: number }; transactions: GoalTransaction[] }>(
        `/api/goals/${goalId}/transactions`
      ),
    enabled: Boolean(goalId),
  });
}

export function useAddGoalTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { goalId: string; type: "CONTRIBUTION" | "WITHDRAWAL"; amount: number; date: string; notes?: string | null }) =>
      api<GoalTransaction & { goal: { savedAmount: number; progress: number } }>(`/api/goals/${input.goalId}/transactions`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidateSavings(qc),
  });
}

// ---------- bills & EMI (Module 7.B) ----------

export function useBills() {
  return useQuery({
    queryKey: qk.bills,
    queryFn: () => api<{ bills: RecurringBillInfo[] }>("/api/bills"),
    staleTime: 5 * 60_000,
  });
}

export interface SaveBillInput {
  id?: string;
  name: string;
  amount: number;
  dueDate: string;
  frequency: Frequency;
  accountId?: string | null;
  reminderDaysBefore: number;
  notes?: string | null;
  isActive?: boolean;
}

export function useSaveBill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveBillInput) =>
      api<RecurringBillInfo>(input.id ? `/api/bills/${input.id}` : "/api/bills", {
        method: input.id ? "PUT" : "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidateSavings(qc),
  });
}

export function useDeleteBill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ id: string }>(`/api/bills/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateSavings(qc),
  });
}

export function usePayBill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { id: string; recordExpense?: boolean }) =>
      api<RecurringBillInfo & { expenseRecorded: boolean }>(`/api/bills/${input.id}/pay`, {
        method: "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidateSavings(qc),
  });
}

// ---------- net worth (Module 7.A) ----------

export function useNetWorth() {
  return useQuery({
    queryKey: qk.netWorth,
    queryFn: () => api<NetWorthResponse>("/api/net-worth"),
    staleTime: 5 * 60_000,
  });
}

export interface SaveNetWorthItemInput {
  id?: string;
  kind: "ASSET" | "LIABILITY";
  category: string;
  name: string;
  amount: number;
  notes?: string | null;
}

export function useSaveNetWorthItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveNetWorthItemInput) =>
      api<NetWorthItemInfo>(input.id ? `/api/net-worth/items/${input.id}` : "/api/net-worth/items", {
        method: input.id ? "PUT" : "POST",
        body: JSON.stringify(input),
      }),
    onSuccess: () => invalidateSavings(qc),
  });
}

export function useDeleteNetWorthItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ id: string }>(`/api/net-worth/items/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateSavings(qc),
  });
}

// ---------- spending insights (Module 7.C) ----------

export function useInsights() {
  return useQuery({
    queryKey: qk.insights,
    queryFn: () => api<{ insights: SpendingInsight[] }>("/api/insights"),
  });
}
