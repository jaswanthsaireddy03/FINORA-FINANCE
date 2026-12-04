"use client";

// CSV import wizard (3 steps): upload + client-side parse/validation →
// server duplicate-aware preview → confirm import. All wizard state resets
// when the dialog closes.
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useImportConfirm, useImportPreview, type CsvRow, type ImportPreviewRow } from "@/lib/hooks";
import { newClientToken, downloadFile } from "@/lib/api";
import { pad } from "@/lib/format";
import { TxAmount, TxTypeBadge, useFin } from "@/components/finora/shared";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { TxType } from "@/lib/types";
import { Check, CircleCheckBig, Download, FileUp, Loader2, RotateCcw, TriangleAlert } from "lucide-react";

// ---------- CSV parsing & row validation ----------

const MAX_ROWS = 500;
const MAX_FILE_BYTES = 5_000_000;
const REQUIRED_HEADERS = ["date", "type", "category", "description", "amount"] as const;

interface InvalidRow {
  rowNumber: number;
  reason: string;
}

interface ParsedCsv {
  rows: CsvRow[];
  invalid: InvalidRow[];
}

type ParseOutcome = { ok: true; data: ParsedCsv } | { ok: false; error: string };

/** Splits CSV text into rows of cells, honouring quoted fields ("" escapes, commas/newlines inside quotes). */
function splitCsv(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inQuotes) {
      if (ch === '"') {
        if (s[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\n") {
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur !== "" || row.length > 0) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

/** Validates y/m/d and returns zero-padded YYYY-MM-DD (UTC-safe), or null when invalid. */
function toYMD(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** Accepts YYYY-MM-DD (tried first), then x/y/z treated day-first (DD/MM/YYYY or MM/DD/YYYY). */
function normalizeDate(raw: string): string | null {
  const v = raw.trim();
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(v);
  if (m) return toYMD(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(v);
  if (m) return toYMD(Number(m[3]), Number(m[2]), Number(m[1]));
  return null;
}

/** Strips currency symbols / thousand separators; must parse to a positive number. */
function normalizeAmount(raw: string): number | null {
  const cleaned = raw.replace(/[^0-9.]/g, "").trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n * 100) / 100;
}

function parseCsvFile(text: string): ParseOutcome {
  const lines = splitCsv(text);
  if (lines.length === 0) return { ok: false, error: "The file is empty." };

  const header = lines[0].map((h) => h.trim().toLowerCase());
  const col: Record<string, number> = {};
  for (const name of [...REQUIRED_HEADERS, "notes"] as string[]) {
    const idx = header.indexOf(name);
    if (idx !== -1) col[name] = idx;
  }
  const missing = REQUIRED_HEADERS.filter((h) => col[h] === undefined);
  if (missing.length > 0) {
    return {
      ok: false,
      error: `Missing required column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}. Expected header row: Date,Type,Category,Description,Amount,Notes.`,
    };
  }

  const dataRows = lines.slice(1).filter((cells) => cells.some((c) => c.trim() !== ""));
  if (dataRows.length === 0) return { ok: false, error: "No data rows found under the header row." };
  if (dataRows.length > MAX_ROWS) {
    return {
      ok: false,
      error: `The file has ${dataRows.length} rows — a single import supports up to ${MAX_ROWS}. Please split the file and import in batches.`,
    };
  }

  const rows: CsvRow[] = [];
  const invalid: InvalidRow[] = [];

  dataRows.forEach((cells, i) => {
    const rowNumber = i + 2; // header is row 1
    const raw = (name: string) => (col[name] !== undefined ? (cells[col[name]] ?? "") : "");

    const date = normalizeDate(raw("date"));
    const typeRaw = raw("type").trim().toLowerCase();
    const type: TxType | null = typeRaw === "income" ? "INCOME" : typeRaw === "expense" ? "EXPENSE" : null;
    const amount = normalizeAmount(raw("amount"));
    const category = raw("category").trim();
    const description = raw("description").trim();
    const notes = raw("notes").trim();

    const reasons: string[] = [];
    if (!date) reasons.push(`invalid or missing date "${raw("date").trim()}" (use YYYY-MM-DD, DD/MM/YYYY or MM/DD/YYYY)`);
    if (!type) reasons.push(`type must be "Income" or "Expense" (found "${raw("type").trim() || "empty"}")`);
    if (amount == null) reasons.push("amount must be a number greater than zero");
    else if (amount > 999_999_999) reasons.push("amount is above the 999,999,999 limit");
    if (!category) reasons.push("category is required");
    else if (category.length > 40) reasons.push("category must be 40 characters or fewer");
    if (!description) reasons.push("description is required");
    else if (description.length > 120) reasons.push("description must be 120 characters or fewer");
    if (notes.length > 500) reasons.push("notes must be 500 characters or fewer");

    if (!date || !type || amount == null || reasons.length > 0) {
      invalid.push({ rowNumber, reason: reasons.join("; ") || "row is invalid" });
      return;
    }

    rows.push({ date, type, category, description, amount, notes: notes || undefined, clientToken: newClientToken() });
  });

  return { ok: true, data: { rows, invalid } };
}

// ---------- template ----------

function pastDateKey(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const TEMPLATE_CSV = [
  "Date,Type,Category,Description,Amount,Notes",
  `${pastDateKey(12)},Income,Salary,Monthly salary credit,45000.00,Example row — replace with your data`,
  `${pastDateKey(5)},Expense,Groceries,Weekly supermarket run,2140.50,Example row — replace with your data`,
].join("\n");

interface ImportResult {
  inserted: number;
  failed: number;
  errors: string[];
}

export function CsvImportModal({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const previewMut = useImportPreview();
  const confirmMut = useImportConfirm();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [parsing, setParsing] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedCsv | null>(null);
  const [preview, setPreview] = useState<ImportPreviewRow[] | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetWizard = () => {
    setStep(1);
    setParsing(false);
    setFileName(null);
    setParseError(null);
    setParsed(null);
    setPreview(null);
    setPreviewError(null);
    setResult(null);
    setDragActive(false);
  };

  // Reset all wizard state whenever the dialog closes.
  useEffect(() => {
    if (!open) resetWizard();
  }, [open]);

  const handleFile = async (file: File) => {
    resetWizard();
    const looksCsv = file.type === "text/csv" || /\.csv$/i.test(file.name);
    if (!looksCsv) {
      setParseError("Please choose a .csv file (comma-separated values).");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setParseError("That file is too large — keep imports under 5 MB and 500 rows.");
      return;
    }
    setParsing(true);
    try {
      const text = await file.text();
      const outcome = parseCsvFile(text);
      if (!outcome.ok) {
        setParseError(outcome.error);
      } else {
        setFileName(file.name);
        setParsed(outcome.data);
      }
    } catch {
      setParseError("Could not read the file — it may be damaged or use an unsupported encoding.");
    } finally {
      setParsing(false);
    }
  };

  const goToPreview = async () => {
    if (!parsed || parsed.rows.length === 0) return;
    setStep(2);
    setPreview(null);
    setPreviewError(null);
    try {
      const res = await previewMut.mutateAsync(parsed.rows);
      setPreview(res.rows);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : "Validation failed — please try again.");
    }
  };

  const confirmImport = async () => {
    if (!preview) return;
    // Duplicates are excluded from the payload by default (the server also skips them).
    const payload = preview.filter((p) => p.status === "valid").map((p) => p.row);
    if (payload.length === 0) return;
    setStep(3);
    setResult(null);
    try {
      const res = await confirmMut.mutateAsync(payload);
      setResult(res);
      if (res.inserted > 0) toast.success(`${res.inserted} transaction${res.inserted === 1 ? "" : "s"} imported.`);
      if (res.failed > 0) toast.error(`${res.failed} row${res.failed === 1 ? "" : "s"} could not be imported.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Import failed.";
      setResult({ inserted: 0, failed: payload.length, errors: [message] });
      toast.error(message);
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([TEMPLATE_CSV], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    downloadFile(url, "finora-import-template.csv");
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    toast.success("Template downloaded — fill in your rows and upload it back.");
  };

  const validCount = preview?.filter((p) => p.status === "valid").length ?? 0;
  const duplicateCount = preview?.filter((p) => p.status === "duplicate").length ?? 0;
  const errorCount = preview?.filter((p) => p.status === "error").length ?? 0;

  const openFilePicker = () => fileInputRef.current?.click();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto max-md:max-h-[94dvh]">
        <DialogHeader>
          <DialogTitle>Import Transactions</DialogTitle>
          <DialogDescription>Upload a CSV file to add many transactions at once.</DialogDescription>
        </DialogHeader>

        <StepIndicator step={step} />

        {/* ---- Step 1: upload ---- */}
        {step === 1 && (
          <div className="space-y-4">
            {parsing ? (
              <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                <Loader2 size={26} className="animate-spin text-primary" aria-hidden="true" />
                <p className="text-sm font-medium">Reading your file…</p>
              </div>
            ) : parsed ? (
              <div className="space-y-3.5">
                <div className="rounded-xl border border-income/25 bg-income/10 p-3.5">
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-income/25 bg-income/12 text-income">
                      <FileUp size={16} aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium" title={fileName ?? undefined}>{fileName}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        <span className="font-semibold text-income finora-numeric">{parsed.rows.length}</span>{" "}
                        row{parsed.rows.length === 1 ? "" : "s"} ready ·{" "}
                        <span className="font-semibold text-expense finora-numeric">{parsed.invalid.length}</span> will be
                        skipped
                      </p>
                    </div>
                  </div>
                  <Button size="sm" variant="outline" className="mt-3" onClick={openFilePicker}>
                    <FileUp size={14} className="mr-1.5" /> Upload a different file
                  </Button>
                </div>

                {parsed.invalid.length > 0 && (
                  <div className="rounded-xl border border-expense/25 bg-expense/10 p-3.5">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-expense">
                      <TriangleAlert size={13} aria-hidden="true" />
                      {parsed.invalid.length} row{parsed.invalid.length === 1 ? "" : "s"} failed validation
                    </p>
                    <div className="mt-2 max-h-40 space-y-1.5 overflow-y-auto pr-1">
                      {parsed.invalid.map((r) => (
                        <p key={r.rowNumber} className="text-[0.68rem] leading-relaxed text-muted-foreground">
                          <span className="font-semibold text-foreground">Row {r.rowNumber}:</span> {r.reason}
                        </p>
                      ))}
                    </div>
                    <p className="mt-2 text-[0.68rem] text-muted-foreground">
                      Invalid rows are excluded — fix them in the file and re-upload to include them.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <>
                {parseError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-expense/25 bg-expense/10 p-3.5"
                  >
                    <TriangleAlert size={15} className="mt-0.5 shrink-0 text-expense" aria-hidden="true" />
                    <p className="text-xs leading-relaxed text-expense">{parseError}</p>
                  </div>
                )}

                <div
                  role="button"
                  tabIndex={0}
                  aria-label="Upload a CSV file — click to browse or drag and drop"
                  onClick={openFilePicker}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openFilePicker();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void handleFile(file);
                  }}
                  className={cn(
                    "flex min-h-44 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-center transition-colors",
                    dragActive
                      ? "border-primary/60 bg-primary/10"
                      : "border-border/80 bg-muted/20 hover:border-primary/40 hover:bg-primary/5"
                  )}
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-full border border-primary/25 bg-primary/10 text-primary">
                    <FileUp size={18} aria-hidden="true" />
                  </span>
                  <p className="text-sm font-medium">Drag &amp; drop your CSV file here</p>
                  <p className="text-xs text-muted-foreground">or click to browse — up to {MAX_ROWS} rows per import</p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  aria-hidden="true"
                  tabIndex={-1}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleFile(file);
                    e.target.value = ""; // allow re-picking the same file
                  }}
                />

                <div className="flex flex-col gap-2.5 rounded-xl border border-border/60 bg-muted/20 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-xs font-medium">Need a starting point?</p>
                    <p className="mt-0.5 text-[0.68rem] leading-relaxed text-muted-foreground">
                      Columns: Date, Type, Category, Description, Amount, Notes — Type is Income or Expense.
                    </p>
                  </div>
                  <Button size="sm" variant="outline" className="shrink-0" onClick={downloadTemplate}>
                    <Download size={14} className="mr-1.5" /> Download template
                  </Button>
                </div>
              </>
            )}
          </div>
        )}

        {/* ---- Step 2: preview & validate ---- */}
        {step === 2 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="rounded-full border-income/25 bg-income/12 font-medium text-income">
                {validCount} ready
              </Badge>
              {duplicateCount > 0 && (
                <Badge variant="secondary" className="rounded-full border-savings/25 bg-savings/12 font-medium text-savings">
                  {duplicateCount} possible duplicate{duplicateCount === 1 ? "" : "s"}
                </Badge>
              )}
              {errorCount > 0 && (
                <Badge variant="secondary" className="rounded-full border-expense/25 bg-expense/12 font-medium text-expense">
                  {errorCount} error{errorCount === 1 ? "" : "s"}
                </Badge>
              )}
              <p className="w-full text-[0.68rem] leading-relaxed text-muted-foreground">
                {duplicateCount > 0
                  ? "Possible duplicates already exist in your ledger — they are excluded from the import automatically."
                  : "Rows with a green badge will be inserted when you confirm the import."}
              </p>
            </div>

            {previewError ? (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-expense/25 bg-expense/10 p-6 text-center">
                <TriangleAlert size={20} className="text-expense" aria-hidden="true" />
                <p className="max-w-md text-sm font-medium text-expense">{previewError}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => void goToPreview()}>Retry</Button>
                  <Button size="sm" variant="ghost" onClick={resetWizard}>Back to upload</Button>
                </div>
              </div>
            ) : previewMut.isPending || !preview ? (
              <div className="space-y-2.5">
                {[0, 1, 2, 3, 4].map((i) => (
                  <div key={i} className="flex items-center gap-3 px-1">
                    <Skeleton className="h-4 w-6" />
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-4 flex-1" />
                    <Skeleton className="h-5 w-24 rounded-full" />
                  </div>
                ))}
              </div>
            ) : (
              <PreviewRows rows={preview} />
            )}
          </div>
        )}

        {/* ---- Step 3: result ---- */}
        {step === 3 && (
          <div className="space-y-4">
            {confirmMut.isPending || !result ? (
              <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                <Loader2 size={28} className="animate-spin text-primary" aria-hidden="true" />
                <p className="text-sm font-semibold">Importing your transactions…</p>
                <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
                  Creating any missing categories and inserting rows — please keep this window open.
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3.5 py-4 text-center">
                <span
                  className={cn(
                    "flex h-16 w-16 items-center justify-center rounded-full border",
                    result.inserted > 0
                      ? "border-income/30 bg-income/12 text-income"
                      : "border-expense/30 bg-expense/12 text-expense"
                  )}
                >
                  {result.inserted > 0 ? (
                    <CircleCheckBig size={30} aria-hidden="true" />
                  ) : (
                    <TriangleAlert size={30} aria-hidden="true" />
                  )}
                </span>
                <div>
                  <p className="text-lg font-bold">
                    <span className="finora-numeric">{result.inserted}</span> transaction
                    {result.inserted === 1 ? "" : "s"} imported
                  </p>
                  <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-muted-foreground">
                    Your ledger, balances and budget have been updated. New categories were created automatically where
                    needed.
                  </p>
                </div>
                {result.failed > 0 && (
                  <div className="w-full rounded-xl border border-expense/25 bg-expense/10 p-3.5 text-left">
                    <p className="flex items-center gap-1.5 text-xs font-medium text-expense">
                      <TriangleAlert size={13} aria-hidden="true" />
                      {result.failed} row{result.failed === 1 ? "" : "s"} could not be imported
                    </p>
                    <ul className="mt-2 max-h-32 list-disc space-y-1 overflow-y-auto pl-4">
                      {result.errors.map((e, i) => (
                        <li key={i} className="text-[0.68rem] leading-relaxed text-muted-foreground">{e}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ---- footer per step ---- */}
        {step === 1 && (
          <DialogFooter className="max-md:pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button
              disabled={!parsed || parsed.rows.length === 0}
              onClick={() => void goToPreview()}
            >
              Continue to Preview{parsed && parsed.rows.length > 0 ? ` (${parsed.rows.length})` : ""}
            </Button>
          </DialogFooter>
        )}
        {step === 2 && (
          <DialogFooter className="max-md:pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button variant="outline" onClick={resetWizard}>
              <RotateCcw size={14} className="mr-1.5" /> Start Over
            </Button>
            <Button disabled={validCount === 0 || previewMut.isPending} onClick={() => void confirmImport()}>
              <Check size={14} className="mr-1.5" />
              Import {validCount} Transaction{validCount === 1 ? "" : "s"}
            </Button>
          </DialogFooter>
        )}
        {step === 3 && (
          <DialogFooter className="max-md:pb-[calc(1rem+env(safe-area-inset-bottom))]">
            {!confirmMut.isPending && result && (
              <>
                <Button variant="outline" onClick={resetWizard}>Import another file</Button>
                <Button onClick={() => onOpenChange(false)}>Done</Button>
              </>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------- step indicator ----------

function StepIndicator({ step }: { step: 1 | 2 | 3 }) {
  const steps = ["Upload", "Preview", "Import"];
  return (
    <ol className="flex items-center gap-1.5 sm:gap-2" aria-label="Import progress">
      {steps.map((label, i) => {
        const n = (i + 1) as 1 | 2 | 3;
        const state = step === n ? "current" : step > n ? "done" : "todo";
        return (
          <li key={label} className="flex items-center gap-1.5 sm:gap-2">
            <span
              className={cn(
                "flex h-6 w-6 items-center justify-center rounded-full border text-[0.68rem] font-bold",
                state === "current" && "border-primary bg-primary text-primary-foreground",
                state === "done" && "border-primary/40 bg-primary/12 text-primary",
                state === "todo" && "border-border bg-muted/40 text-muted-foreground"
              )}
            >
              {state === "done" ? <Check size={12} aria-hidden="true" /> : n}
            </span>
            <span className={cn("text-xs font-medium", state === "todo" ? "text-muted-foreground" : "text-foreground")}>
              {label}
            </span>
            {i < steps.length - 1 && <span className="h-px w-3 bg-border sm:w-6" aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

// ---------- preview rows (table on md+, cards on mobile) ----------

function PreviewRows({ rows }: { rows: ImportPreviewRow[] }) {
  const fin = useFin();
  return (
    <>
      <div className="hidden max-h-[42dvh] overflow-y-auto rounded-lg border border-border/60 md:block">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10 text-[0.7rem] uppercase tracking-wider">#</TableHead>
              <TableHead className="w-28 text-[0.7rem] uppercase tracking-wider">Date</TableHead>
              <TableHead className="text-[0.7rem] uppercase tracking-wider">Description</TableHead>
              <TableHead className="w-24 text-[0.7rem] uppercase tracking-wider">Type</TableHead>
              <TableHead className="w-32 text-right text-[0.7rem] uppercase tracking-wider">Amount</TableHead>
              <TableHead className="w-48 text-[0.7rem] uppercase tracking-wider">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => (
              <TableRow key={p.index}>
                <TableCell className="finora-numeric text-xs text-muted-foreground">{p.index + 1}</TableCell>
                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{fin.date(p.row.date)}</TableCell>
                <TableCell className="max-w-40">
                  <p className="truncate text-sm font-medium" title={p.row.description}>{p.row.description}</p>
                  <p className="mt-0.5 truncate text-[0.68rem] text-muted-foreground">
                    {p.row.category}
                    {p.newCategory && <span className="text-primary"> · new category</span>}
                  </p>
                </TableCell>
                <TableCell><TxTypeBadge type={p.row.type} /></TableCell>
                <TableCell className="text-right"><TxAmount type={p.row.type} amount={p.row.amount} /></TableCell>
                <TableCell>
                  <StatusBadge status={p.status} />
                  {p.message && (
                    <p className="mt-1 text-[0.65rem] leading-snug text-muted-foreground">{p.message}</p>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <div className="max-h-[42dvh] space-y-2.5 overflow-y-auto pr-0.5 md:hidden">
        {rows.map((p) => (
          <div key={p.index} className="rounded-xl border border-border/70 bg-card/60 p-3">
            <div className="flex items-start justify-between gap-2.5">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium" title={p.row.description}>{p.row.description}</p>
                <p className="mt-0.5 text-[0.68rem] text-muted-foreground">
                  #{p.index + 1} · {fin.date(p.row.date)} · {p.row.category}
                  {p.newCategory && <span className="text-primary"> (new)</span>}
                </p>
              </div>
              <TxAmount type={p.row.type} amount={p.row.amount} className="shrink-0 text-sm" />
            </div>
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
              <TxTypeBadge type={p.row.type} />
              <StatusBadge status={p.status} />
            </div>
            {p.message && <p className="mt-1.5 text-[0.65rem] leading-snug text-muted-foreground">{p.message}</p>}
          </div>
        ))}
      </div>
    </>
  );
}

function StatusBadge({ status }: { status: ImportPreviewRow["status"] }) {
  const cfg: Record<ImportPreviewRow["status"], { label: string; cls: string }> = {
    valid: { label: "Ready", cls: "border-income/25 bg-income/12 text-income" },
    duplicate: { label: "Possible duplicate", cls: "border-savings/25 bg-savings/12 text-savings" },
    error: { label: "Error", cls: "border-expense/25 bg-expense/12 text-expense" },
  };
  return (
    <Badge variant="secondary" className={cn("rounded-full font-medium", cfg[status].cls)}>
      {cfg[status].label}
    </Badge>
  );
}
