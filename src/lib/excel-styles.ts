import type ExcelJS from "exceljs";
import { formatDate, getCurrencySymbol } from "@/lib/format";

export const EXCEL_FONT = "Calibri";

export const EXCEL_COLORS = {
  navy: "FF0B1626",
  headerDark: "FF0F172A",
  teal: "FF0D9488",
  tealDark: "FF0F766E",
  filterBg: "FFF1F5F9",
  cardLabelBg: "FFF1F5F9",
  cardValueBg: "FFFFFFFF",
  zebraBg: "FFF8FAFC",
  totalsBg: "FFE2E8F0",
  borderLight: "FFE2E8F0",
  borderMid: "FFCBD5E1",
  borderDark: "FF64748B",
  textPrimary: "FF0F172A",
  textMuted: "FF475569",
  textSubtle: "FF64748B",
  incomeText: "FF15803D",
  incomeBg: "FFDCFCE7",
  expenseText: "FFB91C1C",
  expenseBg: "FFFEE2E2",
  pendingText: "FFB45309",
  pendingBg: "FFFEF3C7",
  transferText: "FFB45309",
  transferBg: "FFFEF3C7",
  white: "FFFFFFFF",
} as const;

export interface ExcelColumnDef {
  header: string;
  align: "left" | "center" | "right";
  minWidth: number;
  maxWidth: number;
  wrap?: boolean;
}

export interface SummaryCardData {
  label: string;
  value: string | number;
  numFmt?: string;
  color?: string;
}

export function mapExcelDateFormat(fmt: string): string {
  switch (fmt) {
    case "dd MMM yyyy":
      return "dd mmm yyyy";
    case "MM/dd/yyyy":
      return "mm/dd/yyyy";
    case "dd/MM/yyyy":
      return "dd/mm/yyyy";
    case "yyyy-MM-dd":
      return "yyyy-mm-dd";
    default:
      return "mmm dd, yyyy";
  }
}

export function currencyNumFmt(currency: string, signed = false): string {
  const sym = getCurrencySymbol(currency).trim();
  const quoted = sym === "AED" ? `"AED "` : `"${sym}"`;
  if (signed) {
    return `+${quoted}#,##0.00;-${quoted}#,##0.00;${quoted}0.00`;
  }
  return `${quoted}#,##0.00;-${quoted}#,##0.00;${quoted}0.00`;
}

export function toClientLocalDate(utcDate: Date, tzOffsetMinutes: number): Date {
  const safeOffset = Number.isFinite(tzOffsetMinutes) ? Math.max(-840, Math.min(840, tzOffsetMinutes)) : 0;
  return new Date(utcDate.getTime() - safeOffset * 60_000);
}

export function formatLocalDateTime(utcDate: Date, tzOffsetMinutes: number, dateFormat: string): string {
  const local = toClientLocalDate(utcDate, tzOffsetMinutes);
  const datePart = formatDate(local, dateFormat);
  const h24 = local.getUTCHours();
  const min = String(local.getUTCMinutes()).padStart(2, "0");
  const ampm = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${datePart} ${String(h12).padStart(2, "0")}:${min} ${ampm}`;
}

export function toExcelTimeSerialDate(utcDate: Date, tzOffsetMinutes: number): Date {
  const local = toClientLocalDate(utcDate, tzOffsetMinutes);
  return new Date(Date.UTC(1899, 11, 30, local.getUTCHours(), local.getUTCMinutes(), local.getUTCSeconds()));
}

export function toExcelDayDate(utcDate: Date): Date {
  return new Date(Date.UTC(utcDate.getUTCFullYear(), utcDate.getUTCMonth(), utcDate.getUTCDate()));
}

export function colLetter(colNumber: number): string {
  let n = colNumber;
  let s = "";
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function estimateWrappedLines(text: string | null | undefined, colWidth: number): number {
  if (!text) return 1;
  const usable = Math.max(10, colWidth - 3);
  return text.split(/\r?\n/).reduce((lines, segment) => {
    const len = segment.trim().length;
    return lines + Math.max(1, Math.ceil(len / usable));
  }, 0);
}

export function thinBoxBorder(color: string = EXCEL_COLORS.borderMid): Partial<ExcelJS.Borders> {
  return {
    top: { style: "thin", color: { argb: color } },
    left: { style: "thin", color: { argb: color } },
    bottom: { style: "thin", color: { argb: color } },
    right: { style: "thin", color: { argb: color } },
  };
}

export function cardSpans(totalCols: number): [number, number][] {
  const base = Math.floor(totalCols / 4);
  const rem = totalCols % 4;
  const spans: [number, number][] = [];
  let cursor = 1;
  for (let i = 0; i < 4; i++) {
    const width = base + (i < rem ? 1 : 0);
    spans.push([cursor, cursor + width - 1]);
    cursor += width;
  }
  return spans;
}

export function renderTitleBanner(
  ws: ExcelJS.Worksheet,
  lastColL: string,
  title: string,
  metaLine: string,
  filterLine: string
) {
  ws.mergeCells(`A1:${lastColL}1`);
  const titleCell = ws.getCell("A1");
  titleCell.value = title;
  titleCell.font = { name: EXCEL_FONT, size: 14, bold: true, color: { argb: EXCEL_COLORS.white } };
  titleCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_COLORS.navy } };
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(1).height = 30;

  ws.mergeCells(`A2:${lastColL}2`);
  const metaCell = ws.getCell("A2");
  metaCell.value = metaLine;
  metaCell.font = { name: EXCEL_FONT, size: 9.5, bold: true, color: { argb: EXCEL_COLORS.white } };
  metaCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_COLORS.teal } };
  metaCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(2).height = 22;

  ws.mergeCells(`A3:${lastColL}3`);
  const filterCell = ws.getCell("A3");
  filterCell.value = filterLine;
  filterCell.font = { name: EXCEL_FONT, size: 9, italic: true, color: { argb: EXCEL_COLORS.textMuted } };
  filterCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_COLORS.filterBg } };
  filterCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(3).height = 20;

  ws.getRow(4).height = 8;
}

export function renderSummaryCardRow(
  ws: ExcelJS.Worksheet,
  labelRowNum: number,
  valueRowNum: number,
  spans: [number, number][],
  cards: SummaryCardData[]
) {
  ws.getRow(labelRowNum).height = 18;
  ws.getRow(valueRowNum).height = 25;

  cards.forEach((card, idx) => {
    const [startCol, endCol] = spans[idx];
    const startL = colLetter(startCol);
    const endL = colLetter(endCol);

    ws.mergeCells(`${startL}${labelRowNum}:${endL}${labelRowNum}`);
    ws.mergeCells(`${startL}${valueRowNum}:${endL}${valueRowNum}`);

    const labelCell = ws.getCell(labelRowNum, startCol);
    labelCell.value = card.label;
    labelCell.font = { name: EXCEL_FONT, size: 8.5, bold: true, color: { argb: EXCEL_COLORS.textMuted } };
    labelCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_COLORS.cardLabelBg } };
    labelCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };

    const valueCell = ws.getCell(valueRowNum, startCol);
    valueCell.value = card.value;
    valueCell.font = { name: EXCEL_FONT, size: 12, bold: true, color: { argb: card.color ?? EXCEL_COLORS.textPrimary } };
    valueCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_COLORS.cardValueBg } };
    valueCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
    if (card.numFmt && typeof card.value === "number") {
      valueCell.numFmt = card.numFmt;
    }

    for (let c = startCol; c <= endCol; c++) {
      ws.getCell(labelRowNum, c).border = {
        top: { style: "thin", color: { argb: EXCEL_COLORS.borderMid } },
        bottom: { style: "thin", color: { argb: EXCEL_COLORS.borderLight } },
        left: c === startCol ? { style: "thin", color: { argb: EXCEL_COLORS.borderMid } } : undefined,
        right: c === endCol ? { style: "thin", color: { argb: EXCEL_COLORS.borderMid } } : undefined,
      };
      ws.getCell(valueRowNum, c).border = {
        bottom: { style: "thin", color: { argb: EXCEL_COLORS.borderMid } },
        left: c === startCol ? { style: "thin", color: { argb: EXCEL_COLORS.borderMid } } : undefined,
        right: c === endCol ? { style: "thin", color: { argb: EXCEL_COLORS.borderMid } } : undefined,
      };
    }
  });
}

export function styleTableHeaderRow(ws: ExcelJS.Worksheet, rowNum: number, columns: ExcelColumnDef[]) {
  const headerRow = ws.getRow(rowNum);
  headerRow.values = columns.map((c) => c.header);
  headerRow.height = 26;
  headerRow.eachCell((cell, colNumber) => {
    const col = columns[colNumber - 1];
    cell.font = { name: EXCEL_FONT, size: 10, bold: true, color: { argb: EXCEL_COLORS.white } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_COLORS.headerDark } };
    cell.border = thinBoxBorder(EXCEL_COLORS.headerDark);
    cell.alignment = { vertical: "middle", horizontal: col.align, wrapText: true };
  });
}

export function applyTotalsRowBaseStyle(ws: ExcelJS.Worksheet, rowNum: number, columns: ExcelColumnDef[]) {
  const totalsRow = ws.getRow(rowNum);
  totalsRow.height = 25;
  for (let c = 1; c <= columns.length; c++) {
    const col = columns[c - 1];
    const cell = totalsRow.getCell(c);
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: EXCEL_COLORS.totalsBg } };
    cell.border = {
      top: { style: "thin", color: { argb: EXCEL_COLORS.borderDark } },
      bottom: { style: "double", color: { argb: EXCEL_COLORS.headerDark } },
      left: { style: "thin", color: { argb: EXCEL_COLORS.borderMid } },
      right: { style: "thin", color: { argb: EXCEL_COLORS.borderMid } },
    };
    cell.font = { name: EXCEL_FONT, size: 10, bold: true, color: { argb: EXCEL_COLORS.textPrimary } };
    cell.alignment = { vertical: "middle", horizontal: col.align };
  }
}
