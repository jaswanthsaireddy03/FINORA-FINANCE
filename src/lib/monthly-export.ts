import { formatDate, getCurrencySymbol } from "@/lib/format";

export interface MonthlyExportBundle {
  meta: {
    month: string;
    label: string;
    generatedAt: string;
    userName: string;
    currency: string;
  };
  overview: {
    openingAvailableBalance: number;
    closingAvailableBalance: number;
    income: number;
    regularIncome: number;
    savingsSourcedIncome: number;
    expenses: number;
    savingsAdded: number;
    savingsWithdrawals: number;
    netSavingsGrowth: number;
    netCashflow: number;
    savingsRate: number;
    totalTransactions: number;
    totalRegisterRecords: number;
  };
  incomeTransactions: {
    id: string;
    date: string;
    description: string;
    source: string;
    accountName: string;
    amount: number;
    isSavingsSourced: boolean;
  }[];
  incomeBySource: { name: string; amount: number; count: number; percentage: number }[];
  expenseTransactions: {
    id: string;
    date: string;
    description: string;
    category: string;
    accountName: string;
    amount: number;
    isSavingsSourced: boolean;
  }[];
  expenseByCategory: { name: string; amount: number; count: number; percentage: number }[];
  savings: {
    openingBalance: number;
    closingBalance: number;
    added: number;
    withdrawn: number;
    netGrowth: number;
    accountDistribution: {
      name: string;
      bankName: string;
      openingBalance: number;
      closingBalance: number;
      sharePct: number;
    }[];
    transactions: {
      id: string;
      date: string;
      description: string;
      categoryOrSource: string;
      accountName: string;
      bankName: string;
      type: string;
      amount: number;
      isInflow: boolean;
      notes: string;
    }[];
  };
  accounts: {
    id: string;
    name: string;
    bankName: string;
    type: string;
    last4: string;
    isSavings: boolean;
    status: string;
    openingBalance: number;
    credits: number;
    debits: number;
    closingBalance: number;
    txCount: number;
  }[];
  budget: {
    hasBudget: boolean;
    limit: number;
    spent: number;
    remaining: number;
    utilization: number;
    status: string;
    categories: {
      category: string;
      limit: number;
      spent: number;
      remaining: number;
      utilization: number;
      status: string;
    }[];
  };
  analytics: {
    monthlyTrend: { month: string; label: string; income: number; expenses: number; savings: number }[];
    dailySpending: { date: string; day: string; income: number; expenses: number }[];
    insights: string[];
  };
  recurring: {
    description: string;
    type: string;
    amount: number;
    frequency: string;
    nextDueDate: string;
    category: string;
    isActive: boolean;
  }[];
  bills: {
    name: string;
    amount: number;
    dueDate: string;
    frequency: string;
    accountName: string;
    status: string;
  }[];
  goals: {
    name: string;
    targetAmount: number;
    savedAmount: number;
    remaining: number;
    completionPct: number;
    accountName: string;
  }[];
  register: {
    id: string;
    date: string;
    description: string;
    category: string;
    transactionType: string;
    accountName: string;
    bankName: string;
    amount: number;
    currency: string;
    savingsClassification: string;
    notes: string;
  }[];
}

function csvEscape(v: string | number): string {
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function fileSlug(label: string): string {
  return label.trim().replace(/\s+/g, "_");
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/** Complete 11-column bordered Excel (.xlsx) export for the selected month. */
export async function generateMonthlyExcel(bundle: MonthlyExportBundle): Promise<number> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "FINORA";
  wb.created = new Date();

  const thinBorder = {
    top: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    left: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    bottom: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
    right: { style: "thin" as const, color: { argb: "FFCBD5E1" } },
  };
  const headerFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF0B1626" } };
  const zebraFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFF8FAFC" } };
  const titleFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF0D9488" } };

  // ── Sheet 1: Complete Transaction Register ──
  const ws = wb.addWorksheet("Transaction Register", { views: [{ state: "frozen", ySplit: 3 }] });

  ws.mergeCells("A1:K1");
  const titleCell = ws.getCell("A1");
  titleCell.value = `FINORA — Monthly Transaction Register (${bundle.meta.label})`;
  titleCell.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
  titleCell.fill = headerFill;
  titleCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(1).height = 26;

  ws.mergeCells("A2:K2");
  const subCell = ws.getCell("A2");
  subCell.value = `Prepared for: ${bundle.meta.userName}   |   Currency: ${bundle.meta.currency}   |   Records: ${bundle.register.length}   |   Generated: ${formatDate(bundle.meta.generatedAt, "MMM dd, yyyy HH:mm")}`;
  subCell.font = { size: 9.5, color: { argb: "FFFFFFFF" } };
  subCell.fill = titleFill;
  subCell.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws.getRow(2).height = 20;

  const headers = [
    "Date",
    "Description",
    "Category",
    "Transaction Type",
    "Account Name",
    "Bank Name",
    "Amount",
    "Currency",
    "Savings Classification",
    "Notes",
    "Record ID",
  ];
  const headerRow = ws.addRow(headers);
  headerRow.height = 22;
  headerRow.eachCell((cell, colNumber) => {
    cell.font = { bold: true, size: 10, color: { argb: "FFFFFFFF" } };
    cell.fill = headerFill;
    cell.border = thinBorder;
    cell.alignment = { vertical: "middle", horizontal: colNumber === 7 ? "right" : "left" };
  });

  bundle.register.forEach((r, idx) => {
    const row = ws.addRow([
      r.date,
      r.description,
      r.category,
      r.transactionType,
      r.accountName,
      r.bankName,
      r.amount,
      r.currency,
      r.savingsClassification,
      r.notes,
      r.id,
    ]);
    row.height = 19;
    const isInc = r.transactionType === "Income" || r.transactionType === "Savings Contribution";
    const isTransfer = r.transactionType === "Internal Transfer";
    row.eachCell((cell, colNumber) => {
      cell.border = thinBorder;
      if (idx % 2 === 1) cell.fill = zebraFill;
      cell.font = { size: 9.5, color: { argb: "FF0F172A" } };
      cell.alignment = { vertical: "middle", horizontal: colNumber === 7 ? "right" : "left" };
      if (colNumber === 7) {
        cell.numFmt = "#,##0.00";
        cell.font = {
          bold: true,
          size: 9.5,
          color: { argb: isTransfer ? "FFD97706" : isInc ? "FF16A34A" : "FFDC2626" },
        };
      }
    });
  });

  const colWidths = [13, 34, 18, 20, 22, 20, 14, 10, 34, 28, 26];
  colWidths.forEach((w, i) => {
    ws.getColumn(i + 1).width = w;
  });

  // ── Sheet 2: Summary & Breakdowns ──
  const ws2 = wb.addWorksheet("Summary & Breakdowns");
  ws2.mergeCells("A1:D1");
  const sTitle = ws2.getCell("A1");
  sTitle.value = `FINORA — Monthly Summary (${bundle.meta.label})`;
  sTitle.font = { bold: true, size: 13, color: { argb: "FFFFFFFF" } };
  sTitle.fill = headerFill;
  sTitle.alignment = { vertical: "middle", horizontal: "left", indent: 1 };
  ws2.getRow(1).height = 26;

  const addBorderedTable = (sectionName: string, cols: string[], rows: (string | number)[][], amountCols: number[] = []) => {
    ws2.addRow([]);
    const secRow = ws2.addRow([sectionName]);
    secRow.getCell(1).font = { bold: true, size: 11, color: { argb: "FF0F172A" } };
    const hRow = ws2.addRow(cols);
    hRow.height = 21;
    hRow.eachCell((cell, cIdx) => {
      cell.font = { bold: true, size: 9.5, color: { argb: "FFFFFFFF" } };
      cell.fill = headerFill;
      cell.border = thinBorder;
      cell.alignment = { vertical: "middle", horizontal: amountCols.includes(cIdx) ? "right" : "left" };
    });
    rows.forEach((r, idx) => {
      const dr = ws2.addRow(r);
      dr.height = 19;
      dr.eachCell((cell, cIdx) => {
        cell.border = thinBorder;
        if (idx % 2 === 1) cell.fill = zebraFill;
        cell.font = { size: 9.5, color: { argb: "FF0F172A" } };
        cell.alignment = { vertical: "middle", horizontal: amountCols.includes(cIdx) ? "right" : "left" };
        if (amountCols.includes(cIdx) && typeof cell.value === "number") {
          cell.numFmt = "#,##0.00";
        }
      });
    });
  };

  addBorderedTable(
    "Executive Financial Overview",
    ["Metric", "Value", "Currency / Unit", "Notes"],
    [
      ["Opening Available Balance", bundle.overview.openingAvailableBalance, bundle.meta.currency, "Balance entering the period"],
      ["Closing Available Balance", bundle.overview.closingAvailableBalance, bundle.meta.currency, "Spendable balance at period end"],
      ["Total Income", bundle.overview.income, bundle.meta.currency, `Regular: ${bundle.overview.regularIncome.toFixed(2)}`],
      ["Total Expenses", bundle.overview.expenses, bundle.meta.currency, "All qualifying expenses"],
      ["Total Savings Added", bundle.overview.savingsAdded, bundle.meta.currency, "Deposits, transfers in & savings credits"],
      ["Total Savings Withdrawals", bundle.overview.savingsWithdrawals, bundle.meta.currency, "Withdrawals from savings"],
      ["Net Savings Growth", bundle.overview.netSavingsGrowth, bundle.meta.currency, `Closing Savings: ${bundle.savings.closingBalance.toFixed(2)}`],
      ["Net Cashflow", bundle.overview.netCashflow, bundle.meta.currency, "Income minus Expenses"],
      ["Savings Rate", `${bundle.overview.savingsRate.toFixed(1)}%`, "%", "Share of income saved"],
      ["Total Transactions", bundle.overview.totalTransactions, "count", `${bundle.overview.totalRegisterRecords} register entries`],
    ],
    [2]
  );

  if (bundle.expenseByCategory.length > 0) {
    addBorderedTable(
      "Expense Breakdown by Category",
      ["Category", "Transactions", "Amount", "Share"],
      bundle.expenseByCategory.map((c) => [c.name, c.count, c.amount, `${c.percentage.toFixed(1)}%`]),
      [2, 3]
    );
  }

  if (bundle.accounts.length > 0) {
    addBorderedTable(
      "Bank Account Summary",
      ["Account", "Opening Balance", "Credits / Debits", "Closing Balance"],
      bundle.accounts.map((a) => [
        `${a.name} (${a.type})`,
        a.openingBalance,
        `+${a.credits.toFixed(2)} / -${a.debits.toFixed(2)}`,
        a.closingBalance,
      ]),
      [2, 4]
    );
  }

  [32, 22, 22, 36].forEach((w, i) => {
    ws2.getColumn(i + 1).width = w;
  });

  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  triggerDownload(blob, `FINORA_Monthly_Transactions_${fileSlug(bundle.meta.label)}.xlsx`);
  return bundle.register.length;
}

/** Complete 11-column CSV export for the selected month. */
export function generateMonthlyCsv(bundle: MonthlyExportBundle): number {
  const header = [
    "Date",
    "Description",
    "Category",
    "Transaction Type",
    "Account Name",
    "Bank Name",
    "Amount",
    "Currency",
    "Savings Classification",
    "Notes",
    "Record ID",
  ];
  const lines = [header.map(csvEscape).join(",")];
  for (const r of bundle.register) {
    lines.push(
      [
        r.date,
        r.description,
        r.category,
        r.transactionType,
        r.accountName,
        r.bankName,
        r.amount.toFixed(2),
        r.currency,
        r.savingsClassification,
        r.notes,
        r.id,
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  triggerDownload(blob, `FINORA_Monthly_Transactions_${fileSlug(bundle.meta.label)}.csv`);
  return bundle.register.length;
}

/** Complete multi-page A4 PDF Monthly Summary Report. */
export async function generateMonthlyPdf(bundle: MonthlyExportBundle, formatMoney: (n: number) => string): Promise<number> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const { meta, overview } = bundle;
  const sym = getCurrencySymbol(meta.currency);
  // Helvetica lacks the Unicode rupee glyph (₹); prefix currency code cleanly so numbers never clip or garble.
  const amt = (n: number) => {
    const clean = formatMoney(n).replace(sym, "").trim();
    return `${meta.currency} ${clean}`;
  };
  const signedAmt = (n: number) => `${n >= 0 ? "+" : "-"}${amt(Math.abs(n))}`;

  const NAVY: [number, number, number] = [11, 22, 38];
  const TEAL: [number, number, number] = [13, 148, 136];
  const TEAL_LIGHT: [number, number, number] = [45, 212, 191];
  const GREEN: [number, number, number] = [22, 163, 74];
  const RED: [number, number, number] = [220, 38, 38];
  const AMBER: [number, number, number] = [217, 119, 6];
  const SLATE_900: [number, number, number] = [15, 23, 42];
  const SLATE_600: [number, number, number] = [71, 85, 105];
  const SLATE_500: [number, number, number] = [100, 116, 139];

  let y = 18;

  const startSectionPage = (sectionTitle: string, subtitle: string) => {
    doc.addPage();
    doc.setFillColor(...NAVY);
    doc.rect(0, 0, 210, 18, "F");
    doc.setFillColor(...TEAL);
    doc.rect(0, 17, 210, 1.2, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text(sectionTitle, 14, 10.5);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(...TEAL_LIGHT);
    doc.text(`${meta.label} · ${subtitle}`, 196, 10.5, { align: "right" });
    y = 26;
  };

  const ensureSpace = (needed: number, onNewPage?: () => void) => {
    if (y + needed > 276) {
      doc.addPage();
      doc.setFillColor(...TEAL);
      doc.rect(0, 0, 210, 2, "F");
      y = 14;
      onNewPage?.();
    }
  };

  const drawTable = (
    headers: { label: string; x: number; align?: "left" | "right" }[],
    rows: { cells: string[]; colors?: ([number, number, number] | null)[] }[],
    emptyMsg: string
  ) => {
    if (rows.length === 0) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(8.5);
      doc.setTextColor(...SLATE_500);
      doc.text(emptyMsg, 14, y + 4);
      y += 10;
      return;
    }
    const drawHeader = () => {
      doc.setFillColor(...NAVY);
      doc.rect(14, y, 182, 6.8, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.3);
      doc.setTextColor(255, 255, 255);
      for (const h of headers) {
        doc.text(h.label, h.x, y + 4.7, { align: h.align ?? "left" });
      }
      y += 6.8;
    };
    ensureSpace(14);
    drawHeader();
    rows.forEach((r, idx) => {
      ensureSpace(6.5, drawHeader);
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(14, y, 182, 6.1, "F");
      }
      doc.setFontSize(7.8);
      r.cells.forEach((cell, cIdx) => {
        const col = headers[cIdx];
        const rgb = r.colors?.[cIdx] ?? SLATE_900;
        doc.setFont("helvetica", cIdx === headers.length - 1 ? "bold" : "normal");
        doc.setTextColor(...rgb);
        doc.text(cell, col.x, y + 4.3, { align: col.align ?? "left" });
      });
      y += 6.1;
    });
    y += 5;
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // PAGE 1: COVER AND FINANCIAL OVERVIEW
  // ═══════════════════════════════════════════════════════════════════════════
  doc.setFillColor(...NAVY);
  doc.rect(0, 0, 210, 44, "F");
  doc.setFillColor(...TEAL);
  doc.rect(0, 42, 210, 2, "F");

  // Vector FINORA emblem + wordmark
  doc.setDrawColor(...TEAL_LIGHT);
  doc.setLineWidth(0.7);
  doc.circle(21, 17, 6.5, "S");
  doc.setFillColor(...TEAL);
  doc.circle(21, 17, 2.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(255, 255, 255);
  doc.text("FINORA", 31, 18.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...TEAL_LIGHT);
  doc.text("FINANCE MADE SMARTER.", 31, 24);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.setTextColor(255, 255, 255);
  doc.text("Monthly Financial Summary", 196, 16, { align: "right" });
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...TEAL_LIGHT);
  doc.text(meta.label, 196, 23, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(203, 213, 225);
  doc.text(`Prepared for: ${meta.userName}`, 14, 36);
  doc.text(`Currency: ${meta.currency} · Generated: ${formatDate(meta.generatedAt, "MMM dd, yyyy")}`, 196, 36, { align: "right" });

  // 10 Financial Summary Cards (2 cols × 5 rows)
  y = 52;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(...SLATE_900);
  doc.text("Executive Financial Overview", 14, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...SLATE_500);
  doc.text("Monthly activity and closing balance positions", 196, y, { align: "right" });
  y += 5;

  const summaryCards: { label: string; value: string; note: string; rgb: [number, number, number] }[] = [
    { label: "1. OPENING AVAILABLE BALANCE", value: amt(overview.openingAvailableBalance), note: "Balance entering the period", rgb: SLATE_900 },
    { label: "2. CLOSING AVAILABLE BALANCE", value: amt(overview.closingAvailableBalance), note: "Spendable balance at period end", rgb: TEAL },
    { label: "3. TOTAL INCOME", value: amt(overview.income), note: `Regular: ${amt(overview.regularIncome)}`, rgb: GREEN },
    { label: "4. TOTAL EXPENSES", value: amt(overview.expenses), note: "All qualifying expense records", rgb: RED },
    { label: "5. TOTAL SAVINGS ADDED", value: amt(overview.savingsAdded), note: "Deposits, transfers in & savings credits", rgb: TEAL },
    { label: "6. TOTAL SAVINGS WITHDRAWALS", value: amt(overview.savingsWithdrawals), note: "Withdrawals from savings accounts", rgb: RED },
    { label: "7. NET SAVINGS GROWTH", value: signedAmt(overview.netSavingsGrowth), note: `Closing Savings: ${amt(bundle.savings.closingBalance)}`, rgb: overview.netSavingsGrowth >= 0 ? GREEN : RED },
    { label: "8. NET CASHFLOW", value: signedAmt(overview.netCashflow), note: "Monthly Income minus Expenses", rgb: overview.netCashflow >= 0 ? GREEN : RED },
    { label: "9. SAVINGS RATE", value: `${overview.savingsRate.toFixed(1)}%`, note: "Share of monthly income saved", rgb: AMBER },
    { label: "10. TOTAL TRANSACTIONS", value: String(overview.totalTransactions), note: `${overview.totalRegisterRecords} total register entries`, rgb: SLATE_900 },
  ];
  const kW = 89;
  const kH = 22;
  summaryCards.forEach((c, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const cx = 14 + col * (kW + 4);
    const cy = y + row * (kH + 3.5);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(cx, cy, kW, kH, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(...SLATE_500);
    doc.text(c.label, cx + 4, cy + 5.5);
    doc.setFontSize(12);
    doc.setTextColor(...c.rgb);
    doc.text(c.value.slice(0, 28), cx + 4, cy + 13);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(...SLATE_600);
    doc.text(c.note.slice(0, 44), cx + 4, cy + 18.5);
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // PAGE 2: COMPLETE INCOME BREAKDOWN
  // ═══════════════════════════════════════════════════════════════════════════
  startSectionPage("2. Complete Income Breakdown", `${bundle.incomeTransactions.length} entries`);
  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(187, 247, 208);
  doc.roundedRect(14, y, 182, 16, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(...GREEN);
  doc.text(`Total Income: ${amt(overview.income)}`, 18, y + 6.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(...SLATE_600);
  doc.text(
    `Regular Income: ${amt(overview.regularIncome)}   |   Savings-Source Income (earmarked): ${amt(overview.savingsSourcedIncome)}`,
    18,
    y + 12.2
  );
  y += 22;

  if (bundle.incomeBySource.length > 0) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...SLATE_900);
    doc.text("Income by Source", 14, y);
    y += 4;
    drawTable(
      [
        { label: "SOURCE", x: 16.5 },
        { label: "TXNS", x: 112, align: "right" },
        { label: "SHARE", x: 145, align: "right" },
        { label: "AMOUNT", x: 193.5, align: "right" },
      ],
      bundle.incomeBySource.map((s) => ({
        cells: [s.name.slice(0, 34), String(s.count), `${s.percentage.toFixed(1)}%`, amt(s.amount)],
        colors: [SLATE_900, SLATE_600, SLATE_600, GREEN],
      })),
      "No income sources recorded."
    );
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text("All Income Transactions", 14, y);
  y += 4;
  drawTable(
    [
      { label: "DATE", x: 16.5 },
      { label: "DESCRIPTION", x: 40 },
      { label: "SOURCE", x: 102 },
      { label: "ACCOUNT", x: 138 },
      { label: "AMOUNT", x: 193.5, align: "right" },
    ],
    bundle.incomeTransactions.map((t) => ({
      cells: [
        t.date,
        t.description.slice(0, 30),
        (t.isSavingsSourced ? `${t.source} *` : t.source).slice(0, 18),
        t.accountName.slice(0, 16),
        `+${amt(t.amount)}`,
      ],
      colors: [SLATE_600, SLATE_900, SLATE_600, SLATE_600, GREEN],
    })),
    `No income transactions recorded in ${meta.label}.`
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // PAGE 3: COMPLETE EXPENSE BREAKDOWN
  // ═══════════════════════════════════════════════════════════════════════════
  startSectionPage("3. Complete Expense Breakdown", `${bundle.expenseTransactions.length} entries`);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text("Category-wise Summary", 14, y);
  y += 4;
  drawTable(
    [
      { label: "CATEGORY", x: 16.5 },
      { label: "TXNS", x: 112, align: "right" },
      { label: "SHARE", x: 145, align: "right" },
      { label: "AMOUNT", x: 193.5, align: "right" },
    ],
    bundle.expenseByCategory.map((c) => ({
      cells: [c.name.slice(0, 34), String(c.count), `${c.percentage.toFixed(1)}%`, amt(c.amount)],
      colors: [SLATE_900, SLATE_600, SLATE_600, RED],
    })),
    `No expense categories recorded in ${meta.label}.`
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text(`All Expense Transactions (Total: ${amt(overview.expenses)})`, 14, y);
  y += 4;
  drawTable(
    [
      { label: "DATE", x: 16.5 },
      { label: "DESCRIPTION", x: 40 },
      { label: "CATEGORY", x: 100 },
      { label: "ACCOUNT", x: 138 },
      { label: "AMOUNT", x: 193.5, align: "right" },
    ],
    bundle.expenseTransactions.map((t) => ({
      cells: [
        t.date,
        t.description.slice(0, 29),
        t.category.slice(0, 18),
        t.accountName.slice(0, 16),
        `-${amt(t.amount)}`,
      ],
      colors: [SLATE_600, SLATE_900, SLATE_600, SLATE_600, RED],
    })),
    `No expense transactions recorded in ${meta.label}.`
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // PAGE 4: SAVINGS REPORT
  // ═══════════════════════════════════════════════════════════════════════════
  startSectionPage("4. Savings Report", `${bundle.savings.transactions.length} savings records`);
  const savCards: [string, string, [number, number, number]][] = [
    ["OPENING SAVINGS", amt(bundle.savings.openingBalance), SLATE_900],
    ["SAVINGS ADDED", `+${amt(bundle.savings.added)}`, GREEN],
    ["WITHDRAWALS", `-${amt(bundle.savings.withdrawn)}`, RED],
    ["NET GROWTH", signedAmt(bundle.savings.netGrowth), bundle.savings.netGrowth >= 0 ? TEAL : RED],
    ["CLOSING SAVINGS", amt(bundle.savings.closingBalance), TEAL],
  ];
  const scW = 34.8;
  savCards.forEach(([lbl, val, rgb], i) => {
    const sx = 14 + i * (scW + 2);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(sx, y, scW, 18, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.2);
    doc.setTextColor(...SLATE_500);
    doc.text(lbl, sx + 2.5, y + 5);
    doc.setFontSize(8.2);
    doc.setTextColor(...rgb);
    doc.text(val.slice(0, 16), sx + 2.5, y + 12.5);
  });
  y += 24;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text("Account-wise Savings Distribution", 14, y);
  y += 4;
  drawTable(
    [
      { label: "ACCOUNT", x: 16.5 },
      { label: "BANK", x: 74 },
      { label: "OPENING", x: 128, align: "right" },
      { label: "CLOSING", x: 168, align: "right" },
      { label: "SHARE", x: 193.5, align: "right" },
    ],
    bundle.savings.accountDistribution.map((a) => ({
      cells: [
        a.name.slice(0, 26),
        a.bankName.slice(0, 20),
        amt(a.openingBalance),
        amt(a.closingBalance),
        `${a.sharePct.toFixed(1)}%`,
      ],
      colors: [SLATE_900, SLATE_600, SLATE_600, TEAL, SLATE_600],
    })),
    "No savings-marked accounts tracked."
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text("Savings Transaction History", 14, y);
  y += 4;
  drawTable(
    [
      { label: "DATE", x: 16.5 },
      { label: "DESCRIPTION", x: 37 },
      { label: "CATEGORY/SOURCE", x: 82 },
      { label: "ACCOUNT", x: 124 },
      { label: "TYPE", x: 149 },
      { label: "AMOUNT", x: 193.5, align: "right" },
    ],
    bundle.savings.transactions.map((s) => ({
      cells: [
        s.date,
        s.description.slice(0, 21),
        s.categoryOrSource.slice(0, 18),
        s.accountName.slice(0, 11),
        s.type.replace("Savings-Source", "Sav.Src").replace("Savings ", "").slice(0, 11),
        `${s.isInflow ? "+" : "-"}${amt(s.amount)}`,
      ],
      colors: [SLATE_600, SLATE_900, SLATE_600, SLATE_600, SLATE_600, s.isInflow ? GREEN : RED],
    })),
    `No savings transactions recorded in ${meta.label}.`
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // PAGE 5: BANK ACCOUNT SUMMARY
  // ═══════════════════════════════════════════════════════════════════════════
  startSectionPage("5. Bank Account Summary", `${bundle.accounts.length} tracked accounts`);
  drawTable(
    [
      { label: "ACCOUNT", x: 16.5 },
      { label: "BANK (MASKED)", x: 56 },
      { label: "TYPE", x: 96 },
      { label: "OPENING", x: 128, align: "right" },
      { label: "CREDITS", x: 152, align: "right" },
      { label: "DEBITS", x: 173, align: "right" },
      { label: "CLOSING", x: 193.5, align: "right" },
    ],
    bundle.accounts.map((a) => ({
      cells: [
        a.name.slice(0, 18),
        `${a.bankName.slice(0, 12)} ${a.last4 !== "—" ? a.last4 : ""}`.trim(),
        a.type,
        amt(a.openingBalance),
        `+${amt(a.credits)}`,
        `-${amt(a.debits)}`,
        amt(a.closingBalance),
      ],
      colors: [SLATE_900, SLATE_600, SLATE_600, SLATE_600, GREEN, RED, TEAL],
    })),
    "No tracked bank accounts."
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // PAGE 6: BUDGET PERFORMANCE
  // ═══════════════════════════════════════════════════════════════════════════
  startSectionPage("6. Budget Performance", bundle.budget.hasBudget ? bundle.budget.status.toUpperCase() : "No budget set");
  if (!bundle.budget.hasBudget) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(...SLATE_600);
    doc.text(`No monthly budget limit was configured for ${meta.label}.`, 14, y + 4);
    y += 12;
  } else {
    const b = bundle.budget;
    const bCards: [string, string, [number, number, number]][] = [
      ["BUDGET LIMIT", amt(b.limit), SLATE_900],
      ["ACTUAL SPENDING", amt(b.spent), RED],
      ["REMAINING", amt(b.remaining), b.remaining >= 0 ? GREEN : RED],
      ["UTILIZATION", `${b.utilization.toFixed(1)}% (${b.status.toUpperCase()})`, b.utilization > 100 ? RED : b.utilization >= 80 ? AMBER : TEAL],
    ];
    bCards.forEach(([lbl, val, rgb], i) => {
      const bx = 14 + i * 46;
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(bx, y, 44, 18, 1.5, 1.5, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.5);
      doc.setTextColor(...SLATE_500);
      doc.text(lbl, bx + 3, y + 5.5);
      doc.setFontSize(9);
      doc.setTextColor(...rgb);
      doc.text(val.slice(0, 20), bx + 3, y + 13);
    });
    y += 24;

    if (b.utilization >= 80) {
      doc.setFillColor(254, 242, 242);
      doc.setDrawColor(254, 202, 202);
      doc.roundedRect(14, y, 182, 10, 1.5, 1.5, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(...RED);
      doc.text(
        b.utilization > 100
          ? `Budget Alert: Spending exceeded the monthly limit by ${amt(Math.abs(b.remaining))}.`
          : `Budget Warning: ${b.utilization.toFixed(1)}% of monthly budget has been utilized.`,
        18,
        y + 6.3
      );
      y += 15;
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(...SLATE_900);
    doc.text("Category-wise Budget Comparison", 14, y);
    y += 4;
    drawTable(
      [
        { label: "CATEGORY", x: 16.5 },
        { label: "BUDGET", x: 94, align: "right" },
        { label: "ACTUAL", x: 124, align: "right" },
        { label: "REMAINING", x: 156, align: "right" },
        { label: "USED", x: 175, align: "right" },
        { label: "STATUS", x: 193.5, align: "right" },
      ],
      b.categories.map((c) => ({
        cells: [
          c.category.slice(0, 26),
          amt(c.limit),
          amt(c.spent),
          amt(c.remaining),
          `${c.utilization.toFixed(0)}%`,
          c.status.toUpperCase(),
        ],
        colors: [SLATE_900, SLATE_600, RED, c.remaining >= 0 ? GREEN : RED, SLATE_600, c.utilization > 100 ? RED : TEAL],
      })),
      "No category-level budgets configured for this month."
    );
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PAGE 7: FINANCIAL ANALYTICS (6 CHARTS + WRITTEN INSIGHTS)
  // ═══════════════════════════════════════════════════════════════════════════
  startSectionPage("7. Financial Analytics", "Visual breakdown & insights");

  // Helper to draw clean horizontal bar chart panel
  const drawBarPanel = (
    x: number,
    py: number,
    w: number,
    h: number,
    title: string,
    items: { label: string; value: number; color: [number, number, number] }[]
  ) => {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, py, w, h, 2, 2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_900);
    doc.text(title, x + 4, py + 6.5);
    if (items.length === 0) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(7.5);
      doc.setTextColor(...SLATE_500);
      doc.text("No data for this chart.", x + 4, py + 15);
      return;
    }
    const maxVal = Math.max(1, ...items.map((it) => Math.abs(it.value)));
    let cy = py + 12;
    const barMaxW = w - 42;
    for (const it of items.slice(0, 5)) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7);
      doc.setTextColor(...SLATE_600);
      doc.text(it.label.slice(0, 14), x + 4, cy + 2.8);
      doc.setFillColor(226, 232, 240);
      doc.roundedRect(x + 32, cy, barMaxW, 3.2, 0.8, 0.8, "F");
      const bw = Math.max(1.5, (Math.abs(it.value) / maxVal) * barMaxW);
      doc.setFillColor(...it.color);
      doc.roundedRect(x + 32, cy, bw, 3.2, 0.8, 0.8, "F");
      cy += 7.2;
    }
  };

  // Row 1: Income vs Expenses + Expense Breakdown
  drawBarPanel(14, y, 89, 50, "1. Income vs Expenses", [
    { label: "Income", value: overview.income, color: GREEN },
    { label: "Expenses", value: overview.expenses, color: RED },
    { label: "Net Cashflow", value: Math.max(0, overview.netCashflow), color: TEAL },
    { label: "Savings Added", value: overview.savingsAdded, color: AMBER },
  ]);
  drawBarPanel(
    107,
    y,
    89,
    50,
    "2. Expense Breakdown by Category",
    bundle.expenseByCategory.slice(0, 5).map((c) => ({ label: c.name, value: c.amount, color: RED }))
  );
  y += 54;

  // Row 2: Monthly Savings Growth (6m) + Daily Spending Trend (top active days)
  drawBarPanel(
    14,
    y,
    89,
    50,
    "3. Monthly Savings Growth (6M)",
    bundle.analytics.monthlyTrend.slice(-5).map((m) => ({
      label: m.label,
      value: m.savings,
      color: m.savings >= 0 ? TEAL : RED,
    }))
  );
  const topDays = [...bundle.analytics.dailySpending]
    .filter((d) => d.expenses > 0 || d.income > 0)
    .slice(-5);
  drawBarPanel(
    107,
    y,
    89,
    50,
    "4. Daily Spending Trend",
    topDays.map((d) => ({ label: d.date.slice(5), value: d.expenses, color: AMBER }))
  );
  y += 54;

  // Row 3: Income Source Breakdown + Bank Account Distribution
  drawBarPanel(
    14,
    y,
    89,
    50,
    "5. Income Source Breakdown",
    bundle.incomeBySource.slice(0, 5).map((s) => ({ label: s.name, value: s.amount, color: GREEN }))
  );
  drawBarPanel(
    107,
    y,
    89,
    50,
    "6. Bank Account Distribution",
    bundle.accounts.slice(0, 5).map((a) => ({ label: a.name, value: Math.max(0, a.closingBalance), color: TEAL }))
  );
  y += 56;

  // Written Financial Insights
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text("Written Financial Insights", 14, y);
  y += 5;
  for (const ins of bundle.analytics.insights) {
    ensureSpace(8);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(...SLATE_600);
    doc.text(`• ${ins}`, 16, y, { maxWidth: 178 });
    y += 6.5;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // PAGE 8: RECURRING PAYMENTS, BILLS AND GOALS
  // ═══════════════════════════════════════════════════════════════════════════
  startSectionPage("8. Recurring Payments, Bills & Goals", "Ongoing obligations & targets");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text("Recurring Transactions", 14, y);
  y += 4;
  drawTable(
    [
      { label: "DESCRIPTION", x: 16.5 },
      { label: "CATEGORY", x: 84 },
      { label: "FREQ", x: 124 },
      { label: "NEXT DUE", x: 152 },
      { label: "AMOUNT", x: 193.5, align: "right" },
    ],
    bundle.recurring.map((r) => ({
      cells: [r.description.slice(0, 28), r.category.slice(0, 18), r.frequency, r.nextDueDate, amt(r.amount)],
      colors: [SLATE_900, SLATE_600, SLATE_600, SLATE_600, r.type === "INCOME" ? GREEN : RED],
    })),
    "No recurring transactions configured."
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text("Bills & EMI", 14, y);
  y += 4;
  drawTable(
    [
      { label: "BILL NAME", x: 16.5 },
      { label: "ACCOUNT", x: 74 },
      { label: "DUE DATE", x: 118 },
      { label: "STATUS", x: 152 },
      { label: "AMOUNT", x: 193.5, align: "right" },
    ],
    bundle.bills.map((b) => ({
      cells: [b.name.slice(0, 26), b.accountName.slice(0, 18), b.dueDate, b.status, amt(b.amount)],
      colors: [SLATE_900, SLATE_600, SLATE_600, b.status.startsWith("Overdue") ? RED : TEAL, RED],
    })),
    "No bills or EMIs tracked."
  );

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(...SLATE_900);
  doc.text("Financial Goals", 14, y);
  y += 4;
  drawTable(
    [
      { label: "GOAL NAME", x: 16.5 },
      { label: "TARGET", x: 102, align: "right" },
      { label: "SAVED", x: 136, align: "right" },
      { label: "REMAINING", x: 170, align: "right" },
      { label: "DONE", x: 193.5, align: "right" },
    ],
    bundle.goals.map((g) => ({
      cells: [g.name.slice(0, 32), amt(g.targetAmount), amt(g.savedAmount), amt(g.remaining), `${g.completionPct.toFixed(0)}%`],
      colors: [SLATE_900, SLATE_600, TEAL, SLATE_600, AMBER],
    })),
    "No financial goals created."
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // PAGE 9+: COMPLETE TRANSACTION REGISTER
  // ═══════════════════════════════════════════════════════════════════════════
  startSectionPage("9. Complete Transaction Register", `${bundle.register.length} total records`);
  drawTable(
    [
      { label: "DATE", x: 16.5 },
      { label: "DESCRIPTION", x: 38 },
      { label: "CATEGORY", x: 92 },
      { label: "TYPE", x: 124 },
      { label: "ACCOUNT", x: 150 },
      { label: "AMOUNT", x: 193.5, align: "right" },
    ],
    bundle.register.map((r) => {
      const isTransfer = r.transactionType === "Internal Transfer";
      const isInc = r.transactionType === "Income" || r.transactionType === "Savings Contribution";
      return {
        cells: [
          r.date,
          r.description.slice(0, 24),
          r.category.slice(0, 14),
          r.transactionType.replace("Savings ", "Sav. ").slice(0, 14),
          r.accountName.slice(0, 14),
          `${isTransfer ? "" : isInc ? "+" : "-"}${amt(r.amount)}`,
        ],
        colors: [SLATE_600, SLATE_900, SLATE_600, isTransfer ? AMBER : SLATE_600, SLATE_600, isTransfer ? SLATE_600 : isInc ? GREEN : RED],
      };
    }),
    `No activity recorded during ${meta.label}.`
  );

  // Final report summary box
  ensureSpace(24);
  doc.setFillColor(...NAVY);
  doc.roundedRect(14, y, 182, 18, 2, 2, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...TEAL_LIGHT);
  doc.text(`Final Statement Summary — ${meta.label}`, 18, y + 6.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(226, 232, 240);
  doc.text(
    `Income: ${amt(overview.income)}  |  Expenses: ${amt(overview.expenses)}  |  Net Cashflow: ${signedAmt(overview.netCashflow)}  |  Closing Savings: ${amt(bundle.savings.closingBalance)}`,
    18,
    y + 13
  );

  // Page numbers & consistent footer across every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, 282, 196, 282);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(...SLATE_500);
    doc.text(`FINORA — ${meta.label} · All amounts in ${meta.currency} · Generated ${formatDate(meta.generatedAt, "MMM dd, yyyy HH:mm")}`, 14, 287);
    doc.text(`Page ${p} of ${totalPages}`, 196, 287, { align: "right" });
  }

  doc.save(`FINORA_Monthly_Summary_${fileSlug(meta.label)}.pdf`);
  return totalPages;
}
