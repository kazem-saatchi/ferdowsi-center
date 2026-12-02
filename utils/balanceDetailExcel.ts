import type { Row, Workbook, Worksheet } from "exceljs";
import type { Charge, Payment, ShopType } from "@prisma/client";
import { labels } from "./label";
import { formatPersianDate, jalaliYearOf } from "./localeDate";
import { calculateMonthlyShare, calculateRentShare } from "./monthlyChargeShare";
import { isRentableShopType, isRentOnlyShopType } from "./shopType";
import {
  addBanner as addBannerRow,
  borderRow,
  createReportSheet,
  downloadWorkbook,
  fillRow,
  type BannerOptions,
  CURRENCY_FORMAT,
  FONT,
  GREY,
  STRONG_BORDER,
  THIN_BORDER,
} from "./excelReport";

/** Which slice of the shop ledger the sheet represents. Mirrors the tab ids in
 *  components/balance/BalanceDetaiTable.tsx. */
export type BalanceDetailVariant = "all" | "proprietor" | "non-proprietor";

export interface BalanceDetailExcelOptions {
  charges: Charge[];
  payments: Payment[];
  variant: BalanceDetailVariant;
  plaque?: string | number;
  /** Newest bank statement row in the database — printed as a warning so the
   *  reader knows later payments are not in this report yet. */
  lastBankTransactionDate?: Date | null;
  /** Current renter. When set, the monthly section prints a renter/owner split
   *  underneath its total. */
  renterId?: string | null;
  ownerName?: string;
  renterName?: string;
  /** On kiosk, parking and board units the proprietor rows are rent: they are
   *  labelled as rent and split between the current and previous renters. */
  shopType?: ShopType;
  /** Print one Jalali year only. Everything before it is carried in as one
   *  opening line per section, everything after it is left out, so each total
   *  is the balance at the end of that year. Omitted: the whole ledger. */
  year?: number | null;
  /** Print the transaction-info (description) column. Default true. Leaving it
   *  out gives the title the room and makes most rows a single line. */
  includeDescription?: boolean;
  fileName?: string;
}

// ── sheet geometry ──────────────────────────────────────────────────────────
// Sized to fit the printable width of A4 portrait with narrow margins (~682px
// of the ~698px available) either way. fitToWidth below is the safety net.

interface ColumnSpec {
  header: string;
  width: number;
  wrap?: boolean;
  currency?: boolean;
}

interface Layout {
  columns: ColumnSpec[];
  lastCol: number;
  includeDescription: boolean;
}

const TITLE_COL = 2;
const AMOUNT_COL = 5;
const BALANCE_COL = 6;
const DESCRIPTION_COL = 7;

function layoutFor(includeDescription: boolean): Layout {
  // Without the 22-wide description, the title takes most of the room (it is
  // the other column that wraps), the rest goes to the name and the amounts.
  const columns: ColumnSpec[] = [
    { header: labels.type, width: 7 },
    { header: labels.title, width: includeDescription ? 16 : 28, wrap: true },
    { header: labels.name, width: includeDescription ? 13 : 17 },
    { header: labels.date, width: 10.5 },
    { header: labels.amountRials, width: includeDescription ? 12 : 15, currency: true },
    { header: labels.balanceRials, width: includeDescription ? 12 : 15, currency: true },
  ];
  if (includeDescription) {
    columns.push({ header: labels.transactionInfo, width: 22, wrap: true });
  }
  return { columns, lastCol: columns.length, includeDescription };
}

/** Excel only auto-fits wrapped rows once it renders them, which some viewers
 *  skip when printing straight from the file. Estimating the height here keeps
 *  the long bank descriptions from being clipped on paper. */
function wrappedRowHeight(
  layout: Layout,
  title: string,
  description: string
): number {
  // Column width is in units of the default font; the 9pt body font fits a
  // little more than one character per unit.
  const linesIn = (text: string, width: number) =>
    Math.ceil(text.length / Math.max(1, Math.floor(width * 1.15)));

  const lines = Math.max(
    1,
    linesIn(title, layout.columns[TITLE_COL - 1].width),
    layout.includeDescription
      ? linesIn(description, layout.columns[DESCRIPTION_COL - 1].width)
      : 0
  );
  return Math.min(120, Math.max(18, lines * 12 + 4));
}

// ── data preparation ────────────────────────────────────────────────────────

interface LedgerRow {
  typeLabel: string;
  isCharge: boolean;
  title: string;
  personName: string;
  date: Date;
  amount: number;
  description: string;
  /** Running balance after this transaction, accumulated within its section. */
  balance: number;
}

/** Merges charges and payments into one ledger and accumulates the running
 *  balance chronologically (charges add, payments subtract), starting from
 *  `opening`. Rows stay oldest-first, matching the on-screen table. */
function buildLedger(
  charges: Charge[],
  payments: Payment[],
  opening = 0
): { rows: LedgerRow[]; total: number } {
  const merged = [
    ...charges.map((charge) => ({ item: charge, isCharge: true })),
    ...payments.map((payment) => ({ item: payment, isCharge: false })),
  ].sort(
    (a, b) => (a.item.date?.getTime() || 0) - (b.item.date?.getTime() || 0)
  );

  let running = opening;
  const rows: LedgerRow[] = merged.map(({ item, isCharge }) => {
    running += isCharge ? item.amount : -item.amount;
    return {
      typeLabel: isCharge ? labels.charge : labels.payment,
      isCharge,
      title: item.title || "",
      personName: item.personName || "",
      date: item.date,
      amount: item.amount || 0,
      description: item.description || "",
      balance: running,
    };
  });

  return { rows, total: running };
}

const balanceOf = (charges: Charge[], payments: Payment[]) =>
  charges.reduce((sum, charge) => sum + charge.amount, 0) -
  payments.reduce((sum, payment) => sum + payment.amount, 0);

/** Splits a ledger around a Jalali year: what came before it (as one opening
 *  balance) and the rows inside it. Rows after the year are dropped. */
export function splitLedgerByYear(
  charges: Charge[],
  payments: Payment[],
  year: number
): { opening: number; charges: Charge[]; payments: Payment[] } {
  const before = <T extends { date: Date }>(rows: T[]) =>
    rows.filter((row) => jalaliYearOf(row.date) < year);
  const within = <T extends { date: Date }>(rows: T[]) =>
    rows.filter((row) => jalaliYearOf(row.date) === year);
  return {
    opening: balanceOf(before(charges), before(payments)),
    charges: within(charges),
    payments: within(payments),
  };
}

/** The ledger as it stood at the end of `year`: every row up to and including
 *  it. The renter/owner and rent splits are worked out on this, so they add up
 *  to the year-end totals they are printed under. */
function upToYearEnd<T extends { date: Date }>(rows: T[], year?: number | null) {
  return year ? rows.filter((row) => jalaliYearOf(row.date) <= year) : rows;
}

// ── sheet building ──────────────────────────────────────────────────────────

const border = (layout: Layout, row: Row) => borderRow(row, layout.lastCol);
const fill = (layout: Layout, row: Row, argb?: string) =>
  fillRow(row, layout.lastCol, argb);
const addBanner = (
  layout: Layout,
  sheet: Worksheet,
  text: string,
  opts: BannerOptions
) => addBannerRow(sheet, layout.lastCol, text, opts);

function variantLabel(
  variant: BalanceDetailVariant,
  shopType?: ShopType
): string {
  if (variant === "proprietor") return proprietorLabels(shopType).section;
  if (variant === "non-proprietor") return labels.monthlyChargeSection;
  return labels.allChargesSection;
}

/** What the proprietor side of the ledger is called: rent on rented-out units,
 *  مالکانه everywhere else. */
function proprietorLabels(shopType?: ShopType) {
  return isRentableShopType(shopType)
    ? { section: labels.rentSection, total: labels.totalRentBalance }
    : {
        section: labels.proprietorChargeSection,
        total: labels.totalProprietorBalance,
      };
}

/** A section total printed for one year says which balance it is. */
const totalLabelFor = (label: string, year?: number | null) =>
  year ? `${label} (${labels.yearEndBalanceSuffix} ${year})` : label;

function addHeaderBlock(
  sheet: Worksheet,
  layout: Layout,
  {
    variant,
    plaque,
    lastBankTransactionDate,
    shopType,
    year,
  }: BalanceDetailExcelOptions
) {
  addBanner(layout, sheet, labels.complexName, {
    height: 30,
    size: 15,
    fillColor: GREY.title,
  });

  const plaquePart = plaque != null ? ` ${plaque}` : "";
  const yearPart = year ? ` — ${labels.reportYearWord} ${year}` : "";
  addBanner(
    layout,
    sheet,
    `${labels.balanceDetailReportTitle}${plaquePart}${yearPart}`,
    { height: 22, size: 12, fillColor: GREY.soft }
  );

  // Info strip: three label/value pairs; the date takes any spare column.
  const info = sheet.addRow([
    labels.plaque,
    plaque ?? "-",
    labels.reportType,
    variantLabel(variant, shopType),
    labels.reportDate,
    formatPersianDate(new Date()),
  ]);
  info.height = 20;
  if (layout.lastCol > 6) {
    sheet.mergeCells(info.number, 6, info.number, layout.lastCol);
  }
  for (let col = 1; col <= layout.lastCol; col++) {
    const cell = info.getCell(col);
    const isLabel = col === 1 || col === 3 || col === 5;
    cell.font = { name: FONT, size: 9, bold: isLabel };
    cell.alignment = {
      horizontal: "center",
      vertical: "middle",
      readingOrder: "rtl",
    };
    if (isLabel) {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: GREY.soft },
      };
    }
  }
  border(layout, info);

  addBanner(
    layout,
    sheet,
    lastBankTransactionDate
      ? `${labels.lastBankTransactionNotePrefix} ${formatPersianDate(
          lastBankTransactionDate
        )} — ${labels.lastBankTransactionNoteSuffix}`
      : labels.noBankTransactionNote,
    {
      height: 30,
      size: 9,
      bold: false,
      italic: true,
      fillColor: GREY.soft,
      wrap: true,
    }
  );

  sheet.addRow([]).height = 6; // spacer
}

function addColumnHeader(sheet: Worksheet, layout: Layout) {
  const row = sheet.addRow(layout.columns.map((column) => column.header));
  row.height = 26;
  for (let col = 1; col <= layout.lastCol; col++) {
    const cell = row.getCell(col);
    cell.font = { name: FONT, size: 9, bold: true };
    cell.alignment = {
      horizontal: "center",
      vertical: "middle",
      wrapText: true,
      readingOrder: "rtl",
    };
  }
  fill(layout, row, GREY.title);
  border(layout, row);
}

/** Renders one ledger block: section banner (optional), column header, the
 *  carried-in balance when printing one year, data rows and the section total.
 *  Returns the section balance. */
function addSection(
  sheet: Worksheet,
  layout: Layout,
  {
    charges,
    payments,
    sectionTitle,
    totalLabel,
    year,
  }: {
    charges: Charge[];
    payments: Payment[];
    sectionTitle?: string;
    totalLabel: string;
    year?: number | null;
  }
): number {
  if (sectionTitle) {
    addBanner(layout, sheet, sectionTitle, {
      height: 22,
      size: 11,
      fillColor: GREY.band,
    });
  }

  addColumnHeader(sheet, layout);

  const period = year
    ? splitLedgerByYear(charges, payments, year)
    : { opening: 0, charges, payments };

  if (year) {
    // Always printed, 0 included, so the reader sees nothing was left out.
    addTotalRow(
      sheet,
      layout,
      `${labels.openingBalanceBeforeYear} ${year}`,
      period.opening,
      GREY.soft
    );
  }

  const { rows, total } = buildLedger(
    period.charges,
    period.payments,
    period.opening
  );

  if (rows.length === 0) {
    const empty = sheet.addRow([labels.noTransactionsInSection]);
    sheet.mergeCells(empty.number, 1, empty.number, layout.lastCol);
    empty.height = 20;
    empty.getCell(1).font = { name: FONT, size: 9, italic: true };
    empty.getCell(1).alignment = {
      horizontal: "center",
      vertical: "middle",
      readingOrder: "rtl",
    };
    border(layout, empty);
  }

  rows.forEach((item) => {
    const values: (string | number)[] = [
      item.typeLabel,
      item.title,
      item.personName,
      formatPersianDate(item.date),
      item.amount,
      item.balance,
    ];
    if (layout.includeDescription) values.push(item.description);
    const row = sheet.addRow(values);
    row.height = wrappedRowHeight(layout, item.title, item.description);

    for (let col = 1; col <= layout.lastCol; col++) {
      const spec = layout.columns[col - 1];
      const cell = row.getCell(col);
      cell.font = { name: FONT, size: 9 };
      cell.alignment = {
        horizontal: "center",
        vertical: "middle",
        wrapText: spec.wrap === true,
        readingOrder: "rtl",
      };
      if (spec.currency) cell.numFmt = CURRENCY_FORMAT;
    }

    // The running balance carries the weight the on-screen colouring used to:
    // a positive figure means the unit still owes money, and prints with a
    // leading minus sign when it is in credit.
    row.getCell(BALANCE_COL).font = { name: FONT, size: 9, bold: true };

    // Charge rows stay white; payments take the faintest tint so the two are
    // still tellable apart on a mono printer.
    fill(layout, row, item.isCharge ? undefined : GREY.faint);
    border(layout, row);
  });

  addTotalRow(sheet, layout, totalLabelFor(totalLabel, year), total, GREY.band);
  return total;
}

function addTotalRow(
  sheet: Worksheet,
  layout: Layout,
  label: string,
  value: number,
  fillColor: string,
  /** The grand total gets a heavier rule — greyscale fills alone are too close
   *  in tone to separate it from the per-section totals in print. */
  strong = false
) {
  const values: (string | number)[] = Array(layout.lastCol).fill("");
  values[BALANCE_COL - 1] = value;
  const row = sheet.addRow(values);
  row.height = 22;
  // Label spans the columns before the amount; the amount sits under "مانده".
  sheet.mergeCells(row.number, 1, row.number, AMOUNT_COL);
  row.getCell(1).value = label;
  row.getCell(1).font = { name: FONT, size: 10, bold: true };
  row.getCell(1).alignment = {
    horizontal: "center",
    vertical: "middle",
    readingOrder: "rtl",
    wrapText: true,
  };

  const amount = row.getCell(BALANCE_COL);
  amount.numFmt = CURRENCY_FORMAT;
  amount.font = { name: FONT, size: 10, bold: true };
  amount.alignment = { horizontal: "center", vertical: "middle" };

  for (let col = BALANCE_COL + 1; col <= layout.lastCol; col++) {
    row.getCell(col).font = { name: FONT, size: 10 };
    row.getCell(col).alignment = { horizontal: "center", vertical: "middle" };
  }

  fill(layout, row, fillColor);
  border(layout, row);

  if (strong) borderRow(row, layout.lastCol, STRONG_BORDER);
}

/** Prints the renter/owner split of the monthly balance directly underneath the
 *  monthly total, with a footnote explaining that ex-renter debt sits with the
 *  owner. */
function addMonthlyShareBlock(
  sheet: Worksheet,
  layout: Layout,
  { charges, payments, renterId, ownerName, renterName, year }: BalanceDetailExcelOptions
) {
  const share = calculateMonthlyShare(
    upToYearEnd(charges, year),
    upToYearEnd(payments, year),
    renterId
  );
  const withName = (label: string, name?: string) =>
    name ? `${label} — ${name}` : label;

  addTotalRow(
    sheet,
    layout,
    withName(labels.renterShareOfMonthly, renterName),
    share.renter,
    GREY.soft
  );
  addTotalRow(
    sheet,
    layout,
    withName(labels.ownerShareOfMonthly, ownerName),
    share.owner,
    GREY.soft
  );
  addBanner(layout, sheet, labels.exRenterShareNote, {
    height: 20,
    size: 8,
    bold: false,
    italic: true,
    fillColor: GREY.soft,
    wrap: true,
  });
}

/** Prints the current/previous renters' split of the rent balance underneath
 *  the rent total of a rented-out unit. */
function addRentShareBlock(
  sheet: Worksheet,
  layout: Layout,
  { charges, payments, renterId, renterName, year }: BalanceDetailExcelOptions
) {
  const share = calculateRentShare(
    upToYearEnd(charges, year),
    upToYearEnd(payments, year),
    renterId
  );

  if (renterId) {
    addTotalRow(
      sheet,
      layout,
      renterName
        ? `${labels.renterShareOfMonthly} — ${renterName}`
        : labels.renterShareOfMonthly,
      share.renter,
      GREY.soft
    );
  }
  addTotalRow(
    sheet,
    layout,
    labels.previousRentersShareOfRent,
    share.previousRenters,
    GREY.soft
  );
  addBanner(layout, sheet, labels.previousRentersRentNote, {
    height: 20,
    size: 8,
    bold: false,
    italic: true,
    fillColor: GREY.soft,
    wrap: true,
  });
}

/** Parking and board units are billed rent only, so their monthly split is
 *  always 0 / 0 and is left out. */
const showMonthlyShare = (options: BalanceDetailExcelOptions) =>
  !!options.renterId && !isRentOnlyShopType(options.shopType);

// ── entry point ─────────────────────────────────────────────────────────────

export const buildBalanceDetailWorkbook = async (
  options: BalanceDetailExcelOptions
): Promise<Workbook> => {
  const { charges, payments, variant, shopType, year } = options;
  const proprietor = proprietorLabels(shopType);
  const rentUnit = isRentableShopType(shopType);
  const layout = layoutFor(options.includeDescription !== false);

  const { workbook, sheet } = await createReportSheet(
    labels.balanceDetailSheetName
  );

  sheet.columns = layout.columns.map((column) => ({ width: column.width }));

  addHeaderBlock(sheet, layout, options);

  if (variant === "all") {
    // Monthly first, proprietor underneath, then the combined balance.
    const monthlyBalance = addSection(sheet, layout, {
      charges: charges.filter((charge) => !charge.proprietor),
      payments: payments.filter((payment) => !payment.proprietor),
      sectionTitle: labels.monthlyChargeSection,
      totalLabel: labels.totalChargeBalance,
      year,
    });

    if (showMonthlyShare(options)) addMonthlyShareBlock(sheet, layout, options);

    sheet.addRow([]).height = 8;

    const proprietorBalance = addSection(sheet, layout, {
      charges: charges.filter((charge) => charge.proprietor),
      payments: payments.filter((payment) => payment.proprietor),
      sectionTitle: proprietor.section,
      totalLabel: proprietor.total,
      year,
    });

    if (rentUnit) addRentShareBlock(sheet, layout, options);

    sheet.addRow([]).height = 8;

    addTotalRow(
      sheet,
      layout,
      totalLabelFor(labels.totalBalance, year),
      monthlyBalance + proprietorBalance,
      GREY.title,
      true
    );
  } else {
    addSection(sheet, layout, {
      charges,
      payments,
      totalLabel:
        variant === "proprietor" ? proprietor.total : labels.totalChargeBalance,
      year,
    });

    // مالکانه is the owner's by definition and needs no split; rent on a
    // rented-out unit is split between the current and previous renters.
    if (variant === "non-proprietor" && showMonthlyShare(options)) {
      addMonthlyShareBlock(sheet, layout, options);
    }
    if (variant === "proprietor" && rentUnit) {
      addRentShareBlock(sheet, layout, options);
    }
  }

  return workbook;
};

export const exportBalanceDetailToExcel = async (
  options: BalanceDetailExcelOptions
) => {
  const { fileName = "Balance-Detail-Report" } = options;
  const workbook = await buildBalanceDetailWorkbook(options);
  await downloadWorkbook(workbook, fileName);
};
