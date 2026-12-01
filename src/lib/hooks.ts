// Data layer: TanStack Query hooks for every YOCA module.
// Mutations invalidate all finance-affected queries so dashboards, budgets,
// reports and notifications stay in sync automatically.
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, newClientToken, queueOfflineTransaction, ApiError, QueuedOfflineError } from "@/lib/api";
import type {
  AppNotification, BudgetResponse, BudgetHistoryItem, CalendarResponse, Category, Goal,
  MonthlySummaryResponse, Recurring, ReportsResponse, ReportRangeKey, SummaryResponse,
  Transaction, TxFilters, TxListResponse, TxType, User, UserSettings, Frequency, CategoryBudgetInfo,
} from "@/lib/types";

export const qk = {
  me: ["me"] as const,
  categories: (type?: string) => ["categories", type ?? "all"] as const,
  transactions: (f: TxFilters) => ["transactions", f] as const,
  summary: (month: string, today: string) => ["summary", month, today] as const,
  reports: (r: ReportRangeInput) => ["reports", r] as const,
  budget: (month: string) => ["budget", month] as const,
  budgetHistory: ["budgetHistory"] as const,
  goals: ["goals"] as const,
  recurring: ["recurring"] as const,
  notifications: ["notifications"] as const,
  calendar: (month: string) => ["calendar", month] as const,
  monthlySummary: (month: string) => ["monthlySummary", month] as const,
};

// ---------- query param helpers ----------

function filtersToParams(f: TxFilters): string {
  const p = new URLSearchParams();
  if (f.search) p.set("search", f.search);
  if (f.type && f.type !== "ALL") p.set("type", f.type);
  if (f.categoryId) p.set("categoryId", f.categoryId);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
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
  void qc.invalidateQueries({ queryKey: ["budgetHistory"] });
  void qc.invalidateQueries({ queryKey: ["calendar"] });
  void qc.invalidateQueries({ queryKey: ["monthlySummary"] });
  void qc.invalidateQueries({ queryKey: ["notifications"] });
  void qc.invalidateQueries({ queryKey: ["me"] });
}

type QueryClient = ReturnType<typeof useQueryClient>;

// ---------- session ----------

export async function fetchMe(): Promise<{ user: User | null; settings: UserSettings | null }> {
  return api<{ user: User | null; settings: UserSettings | null }>("/api/auth/me");
}

export function useMe() {
  return useQuery({
    queryKey: qk.me,
    queryFn: fetchMe,
    staleTime: 30_000,
  });
}

// ---------- categories ----------

export function useCategories(type?: TxType | "ALL") {
  return useQuery({
    queryKey: qk.categories(type),
    queryFn: () => api<Category[]>(`/api/categories${type ? `?type=${type}` : ""}`),
    staleTime: 60_000,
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
    onSuccess: () => invalidateFinance(qc),
  });
}

export function useDeleteTransaction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ id: string }>(`/api/transactions/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateFinance(qc),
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
  return useQuery({
    queryKey: qk.budget(month),
    queryFn: () => api<BudgetResponse>(`/api/budgets?month=${month}`),
  });
}

export interface SaveBudgetInput {
  month: string;
  limit: number;
  categoryBudgets: { categoryId: string; limit: number }[];
}

export function useSaveBudget() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveBudgetInput) =>
      api<BudgetResponse>("/api/budgets", { method: "PUT", body: JSON.stringify(input) }),
    onSuccess: () => invalidateFinance(qc),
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
  return useQuery({ queryKey: qk.goals, queryFn: () => api<Goal[]>("/api/goals") });
}

export interface SaveGoalInput {
  id?: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  targetDate?: string | null;
  description?: string | null;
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
  return useQuery({ queryKey: qk.recurring, queryFn: () => api<Recurring[]>("/api/recurring") });
}

export interface SaveRecurringInput {
  id?: string;
  type: TxType;
  amount: number;
  description: string;
  notes?: string | null;
  categoryId: string;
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
      invalidateFinance(qc);
    },
  });
}

export function useDeleteRecurring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<{ id: string; transactionsKept: number }>(`/api/recurring/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["recurring"] });
      invalidateFinance(qc);
    },
  });
}

/** Processes due recurring transactions; returns number of new transactions created. */
export function useProcessRecurring() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ created: number }>("/api/recurring/process", { method: "POST" }),
    onSuccess: (res) => {
      if (res.created > 0) invalidateFinance(qc);
      else void qc.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

// ---------- notifications ----------

export function useNotifications() {
  return useQuery({
    queryKey: qk.notifications,
    queryFn: () => api<{ notifications: AppNotification[]; unread: number }>("/api/notifications"),
    refetchInterval: 60_000,
  });
}

export function useMarkNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { ids?: string[]; all?: boolean }) =>
      api<{ ok: true }>("/api/notifications/read", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notifications"] }),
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
