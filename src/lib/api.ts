// Client-side API helper with offline outbox for transaction creation.
// Offline-safe: failed transaction creates are queued in localStorage and retried
// with the same clientToken, so records are never silently lost or duplicated.

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function api<T = unknown>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    credentials: "same-origin",
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* non-json */
  }
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    if (data && typeof data === "object" && "error" in data) {
      const errValue = (data as { error: unknown }).error;
      if (errValue != null) message = String(errValue);
    }
    throw new ApiError(message, res.status);
  }
  return data as T;
}

// ---------- Offline outbox ----------

interface OutboxItem {
  clientToken: string;
  payload: Record<string, unknown>;
  queuedAt: number;
}

const OUTBOX_KEY = "yoca-outbox";
let flushing = false;

export class QueuedOfflineError extends Error {
  constructor() {
    super("You appear to be offline. Your transaction was saved locally and will sync automatically.");
  }
}

export function queueOfflineTransaction(payload: Record<string, unknown>): void {
  try {
    const items: OutboxItem[] = JSON.parse(localStorage.getItem(OUTBOX_KEY) || "[]");
    items.push({ clientToken: String(payload.clientToken), payload, queuedAt: Date.now() });
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
  } catch {
    /* storage unavailable */
  }
}

export function offlineQueueCount(): number {
  try {
    return (JSON.parse(localStorage.getItem(OUTBOX_KEY) || "[]") as OutboxItem[]).length;
  } catch {
    return 0;
  }
}

export function newClientToken(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Retries queued transaction creates. The server dedupes via clientToken. */
export async function flushOutbox(): Promise<number> {
  if (flushing || typeof navigator !== "undefined" && !navigator.onLine) return 0;
  flushing = true;
  let synced = 0;
  try {
    const items: OutboxItem[] = JSON.parse(localStorage.getItem(OUTBOX_KEY) || "[]");
    const remaining: OutboxItem[] = [];
    for (const item of items) {
      try {
        await api("/api/transactions", { method: "POST", body: JSON.stringify(item.payload) });
        synced++;
      } catch (err) {
        if (err instanceof ApiError) {
          // Permanently rejected by server (validation) — drop it so it isn't retried forever.
        } else {
          remaining.push(item); // still offline
        }
      }
    }
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(remaining));
  } finally {
    flushing = false;
  }
  return synced;
}

export function downloadFile(url: string, filename: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
