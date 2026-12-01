# Task 5-c — Monthly Budget module (budget-view.tsx)

Agent: 5-c (Budget View)
Date: auto
Status: DONE — ESLint clean (0 errors/warnings), `tsc --noEmit` shows no errors for this file.

## File created

- `src/components/yoca/budget-view.tsx` — exports `BudgetView()` (default export shape expected by `app-shell.tsx` line 19/202). No other file touched.

## What was built

1. **Month navigation header** — chevron prev/next + `formatMonth(month, true)` + utilization subline + "Current Month" quick button (only when off current month). Internal `month` state defaults to `localMonthKey()`; all cards re-query via `useBudget(month)`. Nav also clears local drafts/touched state.
2. **Budget Status card** (SectionCard, PiggyBank) — skeleton while loading; EmptyState "No budget set for {month}" (+ spent so far when > 0) with CTA that smooth-scrolls to the configuration card and focuses the limit input; otherwise "spent of limit" big number, status line with per-status icon (CheckCircle2 / TriangleAlert / OctagonAlert), status-colored utilization % box (top-right, like dashboard), Progress bar with 50/80/100 threshold ticks (title tooltips), 3 mini stat tiles (Budget/Spent/Remaining). Actions: "Edit Budget" (scroll+focus) and "Add Expense" (`openTxModal({ defaultType: "EXPENSE" })`, hidden < sm since the app shell has a global add button).
3. **Monthly Budget Configuration card** (Settings2) — currency-prefixed limit input (inputMode decimal, yoca-numeric, aria-invalid + inline error after touch/save attempt), helper text, "Copy from {prev month}" button (only when `useBudget(addMonths(month,-1)).hasBudget`; copies limit AND category budgets as drafts), Save button → `useSaveBudget().mutateAsync({ month, limit, categoryBudgets })`. Payload always sends the complete desired list (rows with limit > 0) because the API replaces all category budgets. Validation: limit > 0 (error text); rowsTotal > limit → error text + Save disabled. Toast `Budget for {formatMonth(month)} saved.` "Unsaved changes" badge when drafts differ from server.
4. **Category-wise Budgets card** (LayoutGrid) — rows: CategoryBadge, spent + remaining, thin status-colored Progress, utilization % + status chip (On track/Warning/At limit/Over), inline MoneyInput to edit the row limit, Trash button with ConfirmDialog ("Remove this category budget? Its transactions are unaffected."), alert line (icon + text) when status ≥ warning. "Add Category Budget" row: Select of EXPENSE categories not yet configured (`useCategories("EXPENSE")`) + limit input + Add button → appends draft row. Allocation summary (total allocated vs limit + mini progress). EmptyState "No category budgets yet — …". All edits/adds/removals are drafts saved together via the single Save button.
5. **Budget History card** (History) — comparison table (Month/Limit/Spent/Utilization badge green <80 · amber 80–99 · red ≥100, most recent first, horizontally scrollable on mobile via `min-w-[24rem]` + Table's overflow container), recharts v2 BarChart "Budget vs Actual Spending" (X = `monthLabel`, Bar "Budget" #22d3ee, Bar "Spent" #fb7185, ResponsiveContainer height 270, custom tooltip using fin.money, CSS-var axis/grid colors), trend note comparing current vs previous month utilization from history when both exist ("Spending is up 12% vs last month" + sub-line with both percentages).

## Key decisions / notes for other agents

- **Draft sync without effects**: this project's ESLint enables `react-hooks/set-state-in-effect` (error). The spec's "local rows synced from server data with useEffect" was implemented as a *content-signature* pattern instead: `BudgetDraft { signature, month, limit, rows }` state + render-time derivation (`draftActive = draft.signature === serverSignature && draft.month === month`). Semantics identical to the spec's effect: server content changes (real refetch change / month switch / after save) re-seed drafts; identical-content refetches (window focus) keep user edits. All setState calls happen in event handlers only.
- **Status colors** follow the app-wide mapping (ok=income, warning=savings, critical/exceeded=expense). Progress indicator recolored via `[&>[data-slot=progress-indicator]]:bg-*` literal class maps (twMerge-safe). Main bar "ok" uses `bg-primary` to match the dashboard exemplar's `barColor`; category thin bars use the same map.
- Draft rows without server data show spent 0 / status recomputed; rows whose limit was edited locally recompute utilization from the edited limit (server status used only when the limit is unchanged).
- `MoneyInput` helper (currency symbol prefix from `useFin`/`getCurrencySymbol`) used for limit, per-row and add-row inputs; React 19 ref-as-prop passthrough for focus.
- History chart caps to the most recent 12 months; table shows all months desc.
- Removal via Trash is a draft operation — the row disappears after Save (API replace semantics); a toast reminds "save to apply".

## Deviations from the 5-c spec

1. **useEffect draft sync → content-signature render derivation** (see above). Reason: `react-hooks/set-state-in-effect` ESLint error in this repo; behavior preserved.
2. **`/agent-ctx` work record location**: root `/agent-ctx` is not writable in this sandbox (permission denied) — record written to `/home/z/my-project/agent-ctx/5-c-budget-view.md` instead.
3. Minor additions beyond spec: "Unsaved changes" badge, allocation summary bar in the category card, "Add Expense" action (uses the required `openTxModal` CTA), month-nav subline, `aria` labels/`role=group` on the add row, prev-month copy toast wording "review and save".
4. Toast text uses `formatMonth(month)` (e.g. "Budget for Dec 2025 saved.") rather than the raw `YYYY-MM` key.

## Verification

- `bunx eslint src/components/yoca/budget-view.tsx` → exit 0.
- `bunx tsc --noEmit` → 0 errors in budget-view.tsx (remaining project errors are in other agents' pending modules: settings-view/reports-view missing, plus pre-existing examples/skills/recurring/transaction-modal issues — untouched per instructions).
- dev.log: no errors originating from budget-view.tsx; page currently blocked only by parallel-task missing modules (settings-view, reports-view), which other agents own.
