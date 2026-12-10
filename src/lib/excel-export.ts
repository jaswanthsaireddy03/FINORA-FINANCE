import ExcelJS from "exceljs";
import { formatDate, getCurrencySymbol, round2 } from "@/lib/format";
import {
  EXCEL_COLORS,
  EXCEL_FONT,
  type ExcelColumnDef,
  applyTotalsRowBaseStyle,
  cardSpans,
  colLetter,
  currencyNumFmt,
  estimateWrappedLines,
  formatLocalDateTime,
  mapExcelDateFormat,
  renderSummaryCardRow,
  renderTitleBanner,
  styleTableHeaderRow,
  thinBoxBorder,
  toExcelDayDate,
  toExcelTimeSerialDate,
} from "@/lib/excel-styles";

export type ExportScope = "recent" | "ledger";

export interface ExcelTransactionRow {
  id: string;
  date: Date;
  createdAt: Date;
  description: string;
  categoryName: string;
  type: "INCOME" | "EXPENSE";
  accountName: string | null;
  source: "Manual" | "Recurring";
  status: "Completed" | "Pending";
  amount: number;
  runningBalance?: number;
  notes: string | null;
}

export interface BuildTransactionsExcelInput {
  scope: ExportScope;
  userName: string;
  currency: string;
  dateFormat: string;
  tzOffsetMinutes: number;
  dateRangeLabel: string;
  filtersSummary: string;
  openingBalance: number | null;
  closingBalance: number | null;
  transactions: ExcelTransactionRow[];
}

export async function buildTransactionsExcel(input: BuildTransactionsExcelInput): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "FINORA";
  wb.lastModifiedBy = input.userName;
  wb.created = new Date();
  wb.modified = new Date();

  const isLedger = input.scope === "ledger";
  const sheetName = isLedger ? "Transaction Ledger" : "Recent Transactions";
  const HEADER_ROW = 10;

  const columns: ExcelColumnDef[] = isLedger
    ? [
      { header: "#", align: "center", minWidth: 6, maxWidth: 8 },
      { header: "Date", align: "center", minWidth: 14, maxWidth: 16 },
      { header: "Time", align: "center", minWidth: 12, maxWidth: 14 },
      { header: "Description", align: "left", minWidth: 26, maxWidth: 42, wrap: true },
      { header: "Category", align: "left", minWidth: 16, maxWidth: 24 },
      { header: "Type", align: "center", minWidth: 11, maxWidth: 13 },
      { header: "Account", align: "left", minWidth: 16, maxWidth: 24 },
      { header: "Source", align: "center", minWidth: 11, maxWidth: 14 },
      { header: "Status", align: "center", minWidth: 13, maxWidth: 15 },
      { header: "Credit (+)", align: "right", minWidth: 15, maxWidth: 20 },
      { header: "Debit (-)", align: "right", minWidth: 15, maxWidth: 20 },
      { header: "Running Balance", align: "right", minWidth: 17, maxWidth: 22 },
      { header: "Notes", align: "left", minWidth: 20, maxWidth: 36, wrap: true },
    ]
    : [
      { header: "#", align: "center", minWidth: 6, maxWidth: 8 },
      { header: "Date", align: "center", minWidth: 14, maxWidth: 16 },
      { header: "Time", align: "center", minWidth: 12, maxWidth: 14 },
      { header: "Description", align: "left", minWidth: 26, maxWidth: 42, wrap: true },
      { header: "Category", align: "left", minWidth: 16, maxWidth: 24 },
      { header: "Type", align: "center", minWidth: 11, maxWidth: 13 },
      { header: "Account", align: "left", minWidth: 16, maxWidth: 24 },
      { header: "Source", align: "center", minWidth: 11, maxWidth: 14 },
      { header: "Status", align: "center", minWidth: 13, maxWidth: 15 },
      { header: "Amount", align: "right", minWidth: 16, maxWidth: 22 },
      { header: "Notes", align: "left", minWidth: 20, maxWidth: 36, wrap: true },
    ];

  const colCount = columns.length;
  const lastColL = colLetter(colCount);

  const ws = wb.addWorksheet(sheetName, {
    views: [{ state: "frozen", ySplit: HEADER_ROW, showGridLines: true }],
    pageSetup: {
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      paperSize: 9,
    },
  });

  const now = new Date();
  const generatedLabel = formatLocalDateTime(now, input.tzOffsetMinutes, input.dateFormat);
  const excelDateFmt = mapExcelDateFormat(input.dateFormat);
  const moneyFmt = currencyNumFmt(input.currency, false);
  const signedMoneyFmt = currencyNumFmt(input.currency, true);
  const sym = getCurrencySymbol(input.currency);

  let totalIncome = 0;
  let totalExpenses = 0;
  let completedCount = 0;
  let pendingCount = 0;
  for (const tx of input.transactions) {
    if (tx.type === "INCOME") totalIncome = round2(totalIncome + tx.amount);
    else totalExpenses = round2(totalExpenses + tx.amount);
    if (tx.status === "Pending") pendingCount++;
    else completedCount++;
  }
  const netBalance = round2(totalIncome - totalExpenses);

  renderTitleBanner(
    ws,
    lastColL,
    isLedger ? "FINORA — Transaction Ledger Report" : "FINORA — Recent Transactions Report",
    `Prepared for: ${input.userName}   |   Currency: ${input.currency}   |   Date Range: ${input.dateRangeLabel}   |   Generated: ${generatedLabel}`,
    `Applied Filters: ${input.filtersSummary}`
  );

  const spans = cardSpans(colCount);
  renderSummaryCardRow(ws, 5, 6, spans, [
    { label: "TOTAL TRANSACTIONS", value: input.transactions.length, numFmt: "#,##0", color: EXCEL_COLORS.textPrimary },
    { label: "TOTAL INCOME (CREDITS)", value: totalIncome, numFmt: moneyFmt, color: EXCEL_COLORS.incomeText },
    { label: "TOTAL EXPENSES (DEBITS)", value: totalExpenses, numFmt: moneyFmt, color: EXCEL_COLORS.expenseText },
    {
      label: "NET BALANCE",
      value: netBalance,
      numFmt: signedMoneyFmt,
      color: netBalance >= 0 ? EXCEL_COLORS.incomeText : EXCEL_COLORS.expenseText,
    },
  ]);

  renderSummaryCardRow(ws, 7, 8, spans, [
    { label: "COMPLETED TRANSACTIONS", value: completedCount, numFmt: "#,##0", color: EXCEL_COLORS.incomeText },
    {
      label: "PENDING TRANSACTIONS",
      value: pendingCount,
      numFmt: "#,##0",
      color: pendingCount > 0 ? EXCEL_COLORS.pendingText : EXCEL_COLORS.textSubtle,
    },
    isLedger
      ? {
        label: "OPENING BALANCE",
        value: input.openingBalance != null ? input.openingBalance : "N/A (Filtered)",
        numFmt: moneyFmt,
        color: EXCEL_COLORS.tealDark,
      }
      : {
        label: "SELECTED DATE RANGE",
        value: input.dateRangeLabel,
        color: EXCEL_COLORS.tealDark,
      },
    isLedger
      ? {
        label: "CLOSING BALANCE",
        value: input.closingBalance != null ? input.closingBalance : "N/A (Filtered)",
        numFmt: moneyFmt,
        color: input.closingBalance != null && input.closingBalance < 0 ? EXCEL_COLORS.expenseText : EXCEL_COLORS.tealDark,
      }
      : {
        label: "GENERATED DATE & TIME",
        value: generatedLabel,
        color: EXCEL_COLORS.textPrimary,
      },
  ]);

  ws.getRow(9).height = 10;
  styleTableHeaderRow(ws, HEADER_ROW, columns);

  const observedWidths = columns.map((c) => c.header.length + 4);
  const trackWidth = (colIdx: number, text: string) => {
    const len = text.length + 3;
    if (len > observedWidths[colIdx]) observedWidths[colIdx] = len;
  };

  const firstDataRow = HEADER_ROW + 1;
  if (input.transactions.length === 0) {
    ws.mergeCells(`A${firstDataRow}:${lastColL}${firstDataRow}`);
    const emptyCell = ws.getCell(firstDataRow, 1);
    emptyCell.value = "No transactions match the selected filters.";
    emptyCell.font = { name: EXCEL_FONT, size: 10, italic: true, color: { argb: EXCEL_COLORS.textSubtle } };
    emptyCell.alignment = { vertical: "middle", horizontal: "center" };
    emptyCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_COLORS.zebraBg } };
    ws.getRow(firstDataRow).height = 28;
    for (let c = 1; c <= colCount; c++) {
      ws.getCell(firstDataRow, c).border = thinBoxBorder(EXCEL_COLORS.borderLight);
    }
  } else {
    input.transactions.forEach((tx, idx) => {
      const rowNum = firstDataRow + idx;
      const isIncome = tx.type === "INCOME";
      const isZebra = idx % 2 === 1;
      const baseFill: ExcelJS.Fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: isZebra ? EXCEL_COLORS.zebraBg : EXCEL_COLORS.white },
      };

      const accountLabel = tx.accountName || "Unassigned";
      const notesLabel = tx.notes?.trim() || "";
      const dateVal = toExcelDayDate(tx.date);
      const timeVal = toExcelTimeSerialDate(tx.createdAt, input.tzOffsetMinutes);

      const values = isLedger
        ? [
          idx + 1,
          dateVal,
          timeVal,
          tx.description,
          tx.categoryName,
          isIncome ? "Income" : "Expense",
          accountLabel,
          tx.source,
          tx.status,
          isIncome ? tx.amount : null,
          !isIncome ? tx.amount : null,
          tx.runningBalance ?? null,
          notesLabel,
        ]
        : [
          idx + 1,
          dateVal,
          timeVal,
          tx.description,
          tx.categoryName,
          isIncome ? "Income" : "Expense",
          accountLabel,
          tx.source,
          tx.status,
          isIncome ? tx.amount : -tx.amount,
          notesLabel,
        ];

      const row = ws.getRow(rowNum);
      row.values = values;

      trackWidth(0, String(idx + 1));
      trackWidth(1, formatDate(tx.date, input.dateFormat));
      trackWidth(2, "12:00 PM");
      trackWidth(3, tx.description.slice(0, columns[3].maxWidth));
      trackWidth(4, tx.categoryName);
      trackWidth(5, isIncome ? "Income" : "Expense");
      trackWidth(6, accountLabel);
      trackWidth(7, tx.source);
      trackWidth(8, tx.status);
      if (isLedger) {
        if (isIncome) trackWidth(9, `${sym}${tx.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
        else trackWidth(10, `${sym}${tx.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
        if (tx.runningBalance != null) {
          trackWidth(11, `${sym}${tx.runningBalance.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
        }
        trackWidth(12, notesLabel.slice(0, columns[12].maxWidth));
      } else {
        trackWidth(9, `+${sym}${tx.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
        trackWidth(10, notesLabel.slice(0, columns[10].maxWidth));
      }

      for (let c = 1; c <= colCount; c++) {
        const col = columns[c - 1];
        const cell = row.getCell(c);
        cell.border = thinBoxBorder(EXCEL_COLORS.borderLight);
        cell.fill = baseFill;
        cell.font = { name: EXCEL_FONT, size: 10, color: { argb: EXCEL_COLORS.textPrimary } };
        cell.alignment = {
          vertical: "middle",
          horizontal: col.align,
          wrapText: Boolean(col.wrap),
        };

        if (c === 1) {
          cell.numFmt = "#,##0";
          cell.font = { name: EXCEL_FONT, size: 9.5, color: { argb: EXCEL_COLORS.textSubtle } };
        } else if (c === 2) {
          cell.numFmt = excelDateFmt;
        } else if (c === 3) {
          cell.numFmt = "hh:mm AM/PM";
          cell.font = { name: EXCEL_FONT, size: 9.5, color: { argb: EXCEL_COLORS.textMuted } };
        } else if (c === 6) {
          cell.font = {
            name: EXCEL_FONT,
            size: 9.5,
            bold: true,
            color: { argb: isIncome ? EXCEL_COLORS.incomeText : EXCEL_COLORS.expenseText },
          };
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: isIncome ? EXCEL_COLORS.incomeBg : EXCEL_COLORS.expenseBg },
          };
        } else if (c === 9) {
          const isPending = tx.status === "Pending";
          cell.font = {
            name: EXCEL_FONT,
            size: 9.5,
            bold: true,
            color: { argb: isPending ? EXCEL_COLORS.pendingText : EXCEL_COLORS.incomeText },
          };
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: isPending ? EXCEL_COLORS.pendingBg : EXCEL_COLORS.incomeBg },
          };
        } else if (isLedger && c === 10 && isIncome) {
          cell.numFmt = moneyFmt;
          cell.font = { name: EXCEL_FONT, size: 10, bold: true, color: { argb: EXCEL_COLORS.incomeText } };
        } else if (isLedger && c === 11 && !isIncome) {
          cell.numFmt = moneyFmt;
          cell.font = { name: EXCEL_FONT, size: 10, bold: true, color: { argb: EXCEL_COLORS.expenseText } };
        } else if (isLedger && c === 12 && tx.runningBalance != null) {
          cell.numFmt = moneyFmt;
          cell.font = {
            name: EXCEL_FONT,
            size: 10,
            bold: true,
            color: { argb: tx.runningBalance < 0 ? EXCEL_COLORS.expenseText : EXCEL_COLORS.textPrimary },
          };
        } else if (!isLedger && c === 10) {
          cell.numFmt = signedMoneyFmt;
          cell.font = {
            name: EXCEL_FONT,
            size: 10,
            bold: true,
            color: { argb: isIncome ? EXCEL_COLORS.incomeText : EXCEL_COLORS.expenseText },
          };
        } else if (c === colCount && !notesLabel) {
          cell.font = { name: EXCEL_FONT, size: 9.5, color: { argb: EXCEL_COLORS.textSubtle } };
        }
      }

      const descColW = Math.max(columns[3].minWidth, Math.min(columns[3].maxWidth, observedWidths[3]));
      const notesColIdx = colCount - 1;
      const notesColW = Math.max(columns[notesColIdx].minWidth, Math.min(columns[notesColIdx].maxWidth, observedWidths[notesColIdx]));
      const lines = Math.max(
        estimateWrappedLines(tx.description, descColW),
        estimateWrappedLines(notesLabel, notesColW)
      );
      row.height = Math.max(22, lines * 15 + 7);
    });

    const lastDataRow = firstDataRow + input.transactions.length - 1;
    const totalsRowNum = lastDataRow + 1;
    const totalsRow = ws.getRow(totalsRowNum);

    if (isLedger) {
      const creditL = colLetter(10);
      const debitL = colLetter(11);
      totalsRow.getCell(2).value = "TOTAL";
      totalsRow.getCell(4).value = `${input.transactions.length} transaction${input.transactions.length === 1 ? "" : "s"}`;
      totalsRow.getCell(9).value = "Net:";
      totalsRow.getCell(10).value = { formula: `SUM(${creditL}${firstDataRow}:${creditL}${lastDataRow})`, result: totalIncome };
      totalsRow.getCell(11).value = { formula: `SUM(${debitL}${firstDataRow}:${debitL}${lastDataRow})`, result: totalExpenses };
      totalsRow.getCell(12).value = input.closingBalance != null ? input.closingBalance : netBalance;
      trackWidth(9, `${sym}${totalIncome.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
      trackWidth(10, `${sym}${totalExpenses.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
      trackWidth(11, `${sym}${(input.closingBalance ?? netBalance).toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
    } else {
      const amtL = colLetter(10);
      totalsRow.getCell(2).value = "TOTAL";
      totalsRow.getCell(4).value = `${input.transactions.length} transaction${input.transactions.length === 1 ? "" : "s"}`;
      totalsRow.getCell(9).value = "Net:";
      totalsRow.getCell(10).value = { formula: `SUM(${amtL}${firstDataRow}:${amtL}${lastDataRow})`, result: netBalance };
      trackWidth(9, `+${sym}${netBalance.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
    }

    applyTotalsRowBaseStyle(ws, totalsRowNum, columns);

    if (isLedger) {
      totalsRow.getCell(10).numFmt = moneyFmt;
      totalsRow.getCell(10).font = { name: EXCEL_FONT, size: 10, bold: true, color: { argb: EXCEL_COLORS.incomeText } };
      totalsRow.getCell(11).numFmt = moneyFmt;
      totalsRow.getCell(11).font = { name: EXCEL_FONT, size: 10, bold: true, color: { argb: EXCEL_COLORS.expenseText } };
      totalsRow.getCell(12).numFmt = moneyFmt;
      const val = input.closingBalance != null ? input.closingBalance : netBalance;
      totalsRow.getCell(12).font = {
        name: EXCEL_FONT,
        size: 10,
        bold: true,
        color: { argb: val < 0 ? EXCEL_COLORS.expenseText : EXCEL_COLORS.tealDark },
      };
    } else {
      totalsRow.getCell(10).numFmt = signedMoneyFmt;
      totalsRow.getCell(10).font = {
        name: EXCEL_FONT,
        size: 10,
        bold: true,
        color: { argb: netBalance >= 0 ? EXCEL_COLORS.incomeText : EXCEL_COLORS.expenseText },
      };
    }
  }

  ws.autoFilter = {
    from: { row: HEADER_ROW, column: 1 },
    to: { row: HEADER_ROW, column: colCount },
  };

  columns.forEach((col, i) => {
    const w = Math.max(col.minWidth, Math.min(col.maxWidth, observedWidths[i]));
    ws.getColumn(i + 1).width = w;
  });

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}
