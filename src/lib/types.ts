// Shared types used by both the API routes and the client.

export type TxType = "INCOME" | "EXPENSE";
export type RecurringType = "INCOME" | "EXPENSE" | "TRANSFER";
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
  lowBalanceThreshold: number;
  largeExpenseThreshold: number;
  savingsDropPercent: number;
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
  accountId: string | null;
  accountName?: string | null;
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
  /** Total money ADDED to savings accounts during the month — savings inflow
   *  (deposits, transfers in, savings-sourced credits) per the existing
   *  savings classification. Powers the dashboard's "This Month's Savings"
   *  card. Never a balance. */
  savingsAdded: number;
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

export interface UnallocatedCategorySpending {
  categoryId: string;
  name: string;
  color: string | null;
  spent: number;
  shareOfSpent: number;
}

export interface BudgetInsights {
  highestSpendingCategory: { categoryId: string; name: string; color: string | null; amount: number } | null;
  lowestRemainingCategory: { categoryId: string; name: string; color: string | null; remaining: number; limit: number } | null;
  approachingCategories: { categoryId: string; name: string; color: string | null; utilization: number; remaining: number }[];
  exceededCategories: { categoryId: string; name: string; color: string | null; utilization: number; overspent: number }[];
  unallocatedSpent: number;
  elapsedDays: number;
  remainingDays: number;
  totalDays: number;
  isCurrentMonth: boolean;
  isPastMonth: boolean;
  isFutureMonth: boolean;
  dailyAverageSpending: number;
  suggestedDailyAllowance: number | null;
}

export interface BudgetResponse extends BudgetStatusInfo {
  description: string | null;
  allocatedTotal: number;
  unallocatedBudget: number;
  unallocatedSpent: number;
  categoryBudgets: CategoryBudgetInfo[];
  unallocatedCategories: UnallocatedCategorySpending[];
  insights: BudgetInsights;
}

export interface BudgetExpensesResponse {
  transactions: Transaction[];
  total: number;
  page: number;
  pageCount: number;
  totalSpent: number;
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
  accountId: string | null;
  accountName?: string | null;
  progress?: number; // 0-100
  createdAt: string;
}

export interface GoalTransaction {
  id: string;
  goalId: string;
  type: "CONTRIBUTION" | "WITHDRAWAL";
  amount: number;
  date: string;
  notes: string | null;
  createdAt: string;
}

export interface Recurring {
  id: string;
  type: RecurringType;
  amount: number;
  description: string;
  notes: string | null;
  categoryId: string | null;
  category: Category | null;
  accountId: string | null;
  accountName?: string | null;
  toAccountId: string | null;
  toAccountName?: string | null;
  frequency: Frequency;
  startDate: string;
  nextRunDate: string;
  lastRunDate: string | null;
  isActive: boolean;
}

export interface AppNotification {
  id: string;
  type: "BUDGET" | "RECURRING" | "SUMMARY" | "GOAL" | "OVERSPEND" | "SAVINGS" | "LOW_BALANCE" | "BILL" | "LARGE_EXPENSE";
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

// ============ BANK ACCOUNTS / SAVINGS / TRANSFERS ============

export type AccountType = "SAVINGS" | "SALARY" | "CURRENT" | "CASH" | "OTHER";
export type AccountPurpose = "DAILY" | "SAVINGS" | "SALARY" | "EMERGENCY" | "INVESTMENT" | "OTHER";
export type AccountStatus = "ACTIVE" | "INACTIVE";

export interface BankAccountInfo {
  id: string;
  name: string;
  bankName: string;
  type: AccountType;
  last4: string | null;
  openingBalance: number;
  purpose: AccountPurpose;
  minBalance: number | null;
  allowOverdraft: boolean;
  status: AccountStatus;
  isSavings: boolean;
  balance: number;
  credits: number;
  debits: number;
  createdAt: string;
  updatedAt: string;
}

export interface AccountsResponse {
  accounts: BankAccountInfo[];
  totals: {
    combined: number;
    savings: number;
    savingsAccountsCount: number;
    activeCount: number;
  };
}

export interface AccountMovement {
  id: string;
  kind: "INCOME" | "EXPENSE" | "TRANSFER_IN" | "TRANSFER_OUT" | "SAVINGS_IN" | "SAVINGS_OUT" | "GOAL";
  date: string;
  description: string;
  amount: number; // signed from the account's perspective (+ credit / − debit)
  counterName?: string | null;
}

export interface AccountDetailResponse extends BankAccountInfo {
  movements: AccountMovement[];
  monthly: { month: string; label: string; credits: number; debits: number; net: number }[];
}

export interface AccountTransferInfo {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  fromName: string;
  toName: string;
  amount: number;
  date: string;
  description: string;
  notes: string | null;
  status: "COMPLETED" | "CANCELLED";
  createdAt: string;
}

export interface SavingsEntry {
  id: string;
  accountId: string;
  account: { id: string; name: string; bankName: string; color?: string };
  type: "DEPOSIT" | "WITHDRAWAL";
  amount: number;
  date: string;
  description: string;
  notes: string | null;
  sourceType: "EXTERNAL" | "INTERNAL";
  counterAccountId: string | null;
  counterName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SavingsEntryFilters {
  search?: string;
  accountId?: string;
  type?: "DEPOSIT" | "WITHDRAWAL" | "ALL";
  preset?: "today" | "thisWeek" | "thisMonth" | "lastMonth" | "thisYear" | "all" | "custom";
  from?: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD
  sortBy?: "date" | "amount";
  order?: "asc" | "desc";
  page?: number;
  limit?: number;
}

export interface SavingsEntryListResponse {
  entries: SavingsEntry[];
  total: number;
  page: number;
  pageCount: number;
  totals: { deposits: number; withdrawals: number; net: number };
}

export interface SavingsSummaryResponse {
  month: string;
  totalSavings: number;
  addedThisMonth: number;
  withdrawalsThisMonth: number;
  netGrowthThisMonth: number;
  savingsAccountsCount: number;
  monthStartSavings: number;
  prevMonth: { added: number; withdrawals: number; net: number };
  daily: { date: string; label: string; deposits: number; withdrawals: number }[];
  monthly: { month: string; label: string; deposits: number; withdrawals: number; net: number; endBalance: number }[];
  yearly: { year: number; deposits: number; withdrawals: number; net: number }[];
  byAccount: { id: string; name: string; balance: number; deposits: number; withdrawals: number }[];
}

// ---------- Clear All Savings Data (Savings tab only) ----------

/** GET /api/savings/clear — preview of exactly what a clear would remove. */
export interface SavingsClearPreview {
  /** Savings entries (deposits & withdrawals recorded from the Savings module). */
  savingsEntries: number;
  /** Income/expense transactions whose source is a savings-marked account. */
  savingsSourcedTransactions: number;
  goals: number;
  goalTransactions: number;
  notifications: number;
  /** Entries + savings-sourced transactions — the "savings transactions" shown in the Savings tab. */
  savingsTransactions: number;
  /** Every savings-related record that would be deleted. */
  totalRecords: number;
}

/** POST /api/savings/clear — what an executed clear actually deleted. */
export interface SavingsClearResult {
  deleted: {
    savingsEntries: number;
    savingsSourcedTransactions: number;
    goals: number;
    goalTransactions: number;
    notifications: number;
  };
  totalDeleted: number;
}

export interface RecurringBillInfo {
  id: string;
  name: string;
  amount: number;
  dueDate: string;
  frequency: Frequency;
  accountId: string | null;
  accountName: string | null;
  reminderDaysBefore: number;
  notes: string | null;
  lastPaidAt: string | null;
  isActive: boolean;
  daysUntilDue: number;
  createdAt: string;
}

export interface NetWorthItemInfo {
  id: string;
  kind: "ASSET" | "LIABILITY";
  category: string;
  name: string;
  amount: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NetWorthResponse {
  assets: { accounts: number; investments: number; other: number; total: number };
  liabilities: { loans: number; creditCards: number; other: number; total: number };
  netWorth: number;
  items: NetWorthItemInfo[];
}

export interface SpendingInsight {
  id: string;
  icon: string;
  tone: "positive" | "negative" | "neutral";
  title: string;
  text: string;
}

export interface CalendarDay {
  income: number;
  expenses: number;
  savingsIn: number;
  savingsOut: number;
  transfers: number;
  bills: number;
  count: number;
}

export interface CalendarResponse {
  month: string;
  days: Record<number, CalendarDay>;
  recurring: { date: string; description: string; amount: number; type: RecurringType }[];
  bills: { date: string; description: string; amount: number }[];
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
