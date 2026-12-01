// UTC-safe date/money formatting helpers (client + server safe).
// Transaction dates are stored at T00:00:00.000Z of the calendar day and all
// bucketing/formatting uses UTC parts so results never shift with timezones.

const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const DAYS_OF_WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function toDate(v: string | Date): Date {
  return v instanceof Date ? v : new Date(v);
}

export function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/** YYYY-MM-DD of a date, using UTC parts. */
export function dateKey(v: string | Date): string {
  const d = toDate(v);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** YYYY-MM of a date, using UTC parts. */
export function monthKey(v: string | Date): string {
  const d = toDate(v);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`;
}

/** Today's date key in the *user's local* timezone. */
export function localTodayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Current month key in the *user's local* timezone. */
export function localMonthKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function parseDateKey(key: string): Date {
  return new Date(`${key}T00:00:00.000Z`);
}

export function formatDate(v: string | Date, fmt = "MMM dd, yyyy"): string {
  const d = toDate(v);
  const Y = d.getUTCFullYear();
  const M = pad(d.getUTCMonth() + 1);
  const MM = MONTHS_SHORT[d.getUTCMonth()];
  const D = pad(d.getUTCDate());
  switch (fmt) {
    case "dd MMM yyyy":
      return `${D} ${MM} ${Y}`;
    case "MM/dd/yyyy":
      return `${M}/${D}/${Y}`;
    case "dd/MM/yyyy":
      return `${D}/${M}/${Y}`;
    case "yyyy-MM-dd":
      return `${Y}-${M}-${D}`;
    default:
      return `${MM} ${D}, ${Y}`;
  }
}

export function formatMonth(key: string, long = false): string {
  const [y, m] = key.split("-");
  return `${long ? MONTHS_LONG[Number(m) - 1] : MONTHS_SHORT[Number(m) - 1]} ${y}`;
}

export function monthLabel(key: string): string {
  const [y, m] = key.split("-");
  return `${MONTHS_SHORT[Number(m) - 1]} ${y.slice(2)}`;
}

export function formatDayLabel(dateKeyStr: string): string {
  const d = parseDateKey(dateKeyStr);
  return `${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function weekdayShort(v: string | Date): string {
  return DAYS_OF_WEEK[toDate(v).getUTCDay()];
}

/** Month arithmetic on "YYYY-MM" keys. */
export function addMonths(key: string, delta: number): string {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return monthKey(d);
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function monthRange(month: string): { from: Date; to: Date } {
  const [y, m] = month.split("-").map(Number);
  return { from: new Date(Date.UTC(y, m - 1, 1)), to: new Date(Date.UTC(y, m, 0, 23, 59, 59, 999)) };
}

// ---------- Money ----------

export function formatMoney(
  amount: number,
  currency = "INR",
  opts: { compact?: boolean; sign?: boolean; decimals?: number } = {}
): string {
  const abs = Math.abs(amount);
  let body: string;
  if (opts.compact && abs >= 100000) {
    const units: [number, string][] = [
      [10000000, "Cr"],
      [100000, "L"],
      [1000, "K"],
    ];
    const u = units.find(([v]) => abs >= v)!;
    body = `${(abs / u[0]).toFixed(abs / u[0] >= 100 ? 0 : 1)}${u[1]}`;
  } else {
    body = abs.toLocaleString("en-IN", {
      minimumFractionDigits: opts.decimals ?? 2,
      maximumFractionDigits: opts.decimals ?? 2,
    });
  }
  const symbol = getCurrencySymbol(currency);
  const sign = opts.sign ? (amount < 0 ? "-" : "+") : amount < 0 ? "-" : "";
  return `${sign}${symbol}${body}`;
}

export function getCurrencySymbol(code: string): string {
  switch (code) {
    case "USD": return "$";
    case "EUR": return "€";
    case "GBP": return "£";
    case "AED": return "AED ";
    default: return "₹";
  }
}

export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function safeDiv(n: number, d: number): number {
  return d === 0 ? 0 : n / d;
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function relativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(iso, "MMM dd, yyyy");
}

// ---------- report ranges (computed in the user's local timezone) ----------

export type RangeKey = "thisMonth" | "lastMonth" | "thisYear" | "lastYear" | "all" | "custom";

export interface ReportRangeDates {
  key: RangeKey;
  from?: string;
  to: string;
}

export function computeReportRange(key: RangeKey, customFrom?: string, customTo?: string): ReportRangeDates {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const today = localTodayKey();
  const monthStart = `${y}-${pad(m)}-01`;
  const prevY = m === 1 ? y - 1 : y;
  const prevM = m === 1 ? 12 : m - 1;
  const prevStart = `${prevY}-${pad(prevM)}-01`;
  const prevEnd = `${prevY}-${pad(prevM)}-${daysInMonth(`${prevY}-${pad(prevM)}`)}`;

  switch (key) {
    case "thisMonth":
      return { key, from: monthStart, to: today };
    case "lastMonth":
      return { key, from: prevStart, to: prevEnd };
    case "thisYear":
      return { key, from: `${y}-01-01`, to: today };
    case "lastYear":
      return { key, from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    case "all":
      return { key, to: today };
    case "custom":
      return { key, from: customFrom, to: customTo ?? today };
  }
}
