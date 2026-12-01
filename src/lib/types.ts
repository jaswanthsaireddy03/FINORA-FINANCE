// Shared types used by both the API routes and the client.

export type TxType = "INCOME" | "EXPENSE";
export type Frequency = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY";
export type ReportRangeKey = "thisMonth" | "lastMonth" | "thisYear" | "lastYear" | "all" | "custom";

export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface UserSettings {
  currency: string;
  dateFormat: string;
  firstDayOfWeek: number;
  defaultPeriod: string;
  theme: string;
  openingBalance: number;
}

export interface Category {
  id: string;
  name: string;
  type: TxType;
  color: string | null;
  isCustom: boolean;
  transactionCount?: number;
}

export interface Transaction {
  id: string;
  type: TxType;
  amount: number;
  description: string;
  notes: string | null;
  date: string; // ISO (T00:00:00.000Z of the transaction day)
  categoryId: string;
  category: Category;
  recurringId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TxFilters {
  search?: string;
  type?: TxType | "ALL";
  categoryId?: string;
  from?: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD (inclusive)
  minAmount?: number;
  maxAmount?: number;
  sortBy?: "date" | "amount";
  order?: "asc" | "desc";
  page?: number;
  limit?: number;
}

export interface TxListResponse {
  transactions: Transaction[];
  total: number;
  page: number;
  pageCount: number;
  totals: { income: number; expense: number; net: number };
}

export interface MonthStats {
  income: number;
  expenses: number;
  savings: number;
  savingsRate: number;
  transactions: number;
}

export interface BudgetStatusInfo {
  month: string;
  hasBudget: boolean;
  limit: number;
  spent: number;
  remaining: number;
  utilization: number; // 0-100+
  status: "none" | "ok" | "warning" | "critical" | "exceeded";
}

export interface CategoryBudgetInfo {
  categoryId: string;
  name: string;
  color: string | null;
  limit: number;
  spent: number;
  remaining: number;
  utilization: number;
  status: "ok" | "warning" | "critical" | "exceeded";
}

export interface BudgetResponse extends BudgetStatusInfo {
  categoryBudgets: CategoryBudgetInfo[];
}

export interface BudgetHistoryItem {
  month: string;
  limit: number;
  spent: number;
  utilization: number;
}

export interface SummaryResponse {
  openingBalance: number;
  totalIncome: number;
  totalExpenses: number;
  availableBalance: number;
  thisMonth: MonthStats;
  prevMonth: MonthStats;
  today: { expenses: number; transactions: number };
  budget: BudgetStatusInfo;
}

export interface CategoryBreakdown {
  name: string;
  amount: number;
  percentage: number;
  count: number;
  color: string | null;
}

export interface Insight {
  id: string;
  icon: string;
  tone: "positive" | "negative" | "neutral";
  title: string;
  text: string;
}

export interface ReportPeriod {
  from: string;
  to: string;
  label: string;
  key: ReportRangeKey;
}

export interface ReportsResponse {
  period: ReportPeriod;
  summary: {
    income: number;
    expenses: number;
    net: number;
    savingsRate: number;
    transactions: number;
    topCategory: { name: string; amount: number; percentage: number } | null;
  };
  prevSummary: { income: number; expenses: number; net: number; transactions: number };
  expenseByCategory: CategoryBreakdown[];
  incomeBySource: CategoryBreakdown[];
  monthlyTrend: { month: string; income: number; expenses: number; savings: number }[];
  dailySpending: { date: string; label: string; expenses: number; income: number }[];
  dailyGranularity: "day" | "week";
  insights: Insight[];
}

export interface Goal {
  id: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  targetDate: string | null;
  description: string | null;
  createdAt: string;
}

export interface Recurring {
  id: string;
  type: TxType;
  amount: number;
  description: string;
  notes: string | null;
  categoryId: string;
  category: Category;
  frequency: Frequency;
  startDate: string;
  nextRunDate: string;
  lastRunDate: string | null;
  isActive: boolean;
}

export interface AppNotification {
  id: string;
  type: "BUDGET" | "RECURRING" | "SUMMARY" | "GOAL" | "OVERSPEND";
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface CalendarDay {
  income: number;
  expenses: number;
  count: number;
}

export interface CalendarResponse {
  month: string;
  days: Record<number, CalendarDay>;
  recurring: { date: string; description: string; amount: number; type: TxType }[];
}

export interface MonthlySummaryResponse {
  month: string;
  label: string;
  income: number;
  expenses: number;
  net: number;
  savingsRate: number;
  topCategory: { name: string; amount: number } | null;
  transactions: number;
  prev: {
    income: number;
    expenses: number;
    net: number;
    savingsRate: number;
    transactions: number;
    topCategory: { name: string; amount: number } | null;
  };
}
