// Shared constants: currencies, date formats, default categories + icon mapping.

// ---------- bank account labels (client + server safe) ----------

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  SAVINGS: "Savings Account",
  SALARY: "Salary Account",
  CURRENT: "Current Account",
  CASH: "Cash",
  OTHER: "Other",
};

export const ACCOUNT_PURPOSE_LABELS: Record<string, string> = {
  DAILY: "Daily Expenses",
  SAVINGS: "Savings",
  SALARY: "Salary",
  EMERGENCY: "Emergency Fund",
  INVESTMENT: "Investments",
  OTHER: "Other",
};

export const CURRENCIES: Record<string, { code: string; symbol: string; label: string; locale: string }> = {
  INR: { code: "INR", symbol: "₹", label: "Indian Rupee", locale: "en-IN" },
  USD: { code: "USD", symbol: "$", label: "US Dollar", locale: "en-US" },
  EUR: { code: "EUR", symbol: "€", label: "Euro", locale: "de-DE" },
  GBP: { code: "GBP", symbol: "£", label: "British Pound", locale: "en-GB" },
  AED: { code: "AED", symbol: "د.إ", label: "UAE Dirham", locale: "en-AE" },
};

export const DATE_FORMATS = [
  { value: "MMM dd, yyyy", label: "Jan 15, 2025" },
  { value: "dd MMM yyyy", label: "15 Jan 2025" },
  { value: "MM/dd/yyyy", label: "01/15/2025" },
  { value: "dd/MM/yyyy", label: "15/01/2025" },
  { value: "yyyy-MM-dd", label: "2025-01-15" },
];

export const DASHBOARD_PERIODS = [
  { value: "thisMonth", label: "This Month" },
  { value: "lastMonth", label: "Last Month" },
  { value: "thisYear", label: "This Year" },
  { value: "lastYear", label: "Last Year" },
  { value: "all", label: "All Time" },
];

export interface DefaultCategory {
  name: string;
  type: "INCOME" | "EXPENSE";
  color: string;
  icon: string;
}

export const DEFAULT_CATEGORIES: DefaultCategory[] = [
  // Income sources
  { name: "Salary", type: "INCOME", color: "#10b981", icon: "Briefcase" },
  { name: "Freelancing", type: "INCOME", color: "#06b6d4", icon: "Laptop" },
  { name: "Business", type: "INCOME", color: "#14b8a6", icon: "Building2" },
  { name: "Investments", type: "INCOME", color: "#8b5cf6", icon: "TrendingUp" },
  { name: "Interest", type: "INCOME", color: "#84cc16", icon: "Percent" },
  { name: "Rental Income", type: "INCOME", color: "#f59e0b", icon: "KeyRound" },
  { name: "Gifts", type: "INCOME", color: "#ec4899", icon: "Gift" },
  { name: "Other Income", type: "INCOME", color: "#64748b", icon: "CircleDollarSign" },
  // Expense categories
  { name: "Food & Dining", type: "EXPENSE", color: "#f97316", icon: "Utensils" },
  { name: "Groceries", type: "EXPENSE", color: "#84cc16", icon: "ShoppingCart" },
  { name: "Transportation", type: "EXPENSE", color: "#06b6d4", icon: "Bus" },
  { name: "Shopping", type: "EXPENSE", color: "#ec4899", icon: "ShoppingBag" },
  { name: "Rent", type: "EXPENSE", color: "#8b5cf6", icon: "Home" },
  { name: "Electricity", type: "EXPENSE", color: "#eab308", icon: "Zap" },
  { name: "Water Bills", type: "EXPENSE", color: "#0ea5e9", icon: "Droplets" },
  { name: "Internet & Mobile", type: "EXPENSE", color: "#14b8a6", icon: "Wifi" },
  { name: "Healthcare", type: "EXPENSE", color: "#f43f5e", icon: "HeartPulse" },
  { name: "Education", type: "EXPENSE", color: "#a855f7", icon: "GraduationCap" },
  { name: "Entertainment", type: "EXPENSE", color: "#d946ef", icon: "Clapperboard" },
  { name: "Travel", type: "EXPENSE", color: "#2dd4bf", icon: "Plane" },
  { name: "EMI & Loans", type: "EXPENSE", color: "#ef4444", icon: "Landmark" },
  { name: "Insurance", type: "EXPENSE", color: "#64748b", icon: "Shield" },
  { name: "Personal Care", type: "EXPENSE", color: "#f472b6", icon: "Sparkles" },
  { name: "Subscriptions", type: "EXPENSE", color: "#0891b2", icon: "Repeat" },
  { name: "Family Expenses", type: "EXPENSE", color: "#fbbf24", icon: "Users" },
  { name: "Other Expenses", type: "EXPENSE", color: "#94a3b8", icon: "Wallet" },
];

// Lucide icon component names mapped for category display.
export const CATEGORY_ICON_MAP: Record<string, string> = {
  ...Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [`${c.type}:${c.name}`, c.icon])),
  "INCOME:Savings": "PiggyBank",
  "EXPENSE:Savings": "PiggyBank",
};

export const CATEGORY_COLOR_PALETTE = [
  "#06b6d4", "#14b8a6", "#10b981", "#84cc16", "#eab308",
  "#f59e0b", "#f97316", "#f43f5e", "#ec4899", "#d946ef",
  "#a855f7", "#64748b",
];

// Case-insensitive palette membership check. The palette above is lowercase
// while the database stores colors UPPERCASE, so comparing raw strings with
// includes() silently rejects every valid color — always normalise both sides.
export function isPaletteColor(color: string): boolean {
  const c = color.trim().toLowerCase();
  return CATEGORY_COLOR_PALETTE.some((p) => p.toLowerCase() === c);
}

export const FREQUENCY_LABELS: Record<string, string> = {
  DAILY: "Daily",
  WEEKLY: "Weekly",
  MONTHLY: "Monthly",
  YEARLY: "Yearly",
};
