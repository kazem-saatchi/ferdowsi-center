// Printable report for /admin/person-balance: one person, one row per unit they
// hold, split into a monthly, a proprietor (مالکانه) and a rent section like the
// unit balance-detail report, on the same A4 sheet as the other balance reports.
import type { Row, Workbook, Worksheet } from "exceljs";
import type {
  LedgerTotals,
  PersonBalanceSummary,
  PersonUnitBalance,
} from "@/app/api/actions/balance/getPersonBalance";
import { labels } from "./label";
import { formatPersianDate } from "./localeDate";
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
} from "./excelReport";
import { isRentableShopType, shopTypeLabel } from "./shopType";

export interface PersonBalanceExcelOptions {
  person: { firstName: string; lastName: string; IdNumber: string; phoneOne: string };
  units: PersonUnitBalance[];
  summary: PersonBalanceSummary;
  fileName?: string;
}

// ── sheet geometry ──────────────────────────────────────────────────────────
// Sized to A4 portrait with narrow margins (~698px; px ≈ width × 7 + 5), as in
// the all-shops report; fitToWidth is the safety net.

interface ColumnSpec {
  header: string;
  width: number;
  value: (
    unit: PersonUnitBalance,
    index: number,
    figures: LedgerTotals
  ) => string | number;
  currency?: boolean;
}

export interface LedgerSection {
  key: "monthly" | "proprietor" | "rent";
  /** Which of the unit's two ledgers (split by the `proprietor` flag) the
   *  section reads. */
  ledger: "monthly" | "proprietor";
  title: string;
  totalLabel: string;
  /** Whether a unit belongs in this section at all. */
  includes: (unit: PersonUnitBalance) => boolean;
}

/** The sections of the table — monthly first, then the proprietor ledger, as in
 *  the balance-detail report. The proprietor ledger means مالکانه on stores and
 *  offices but rent on the units the management rents out, so it is printed as
 *  two sections. Shared with the page so the table and the sheet stay in step. */
export const LEDGER_SECTIONS: readonly LedgerSection[] = [
  {
    key: "monthly",
    ledger: "monthly",
    title: labels.monthlyChargeSection,
    totalLabel: labels.totalChargeBalance,
    includes: () => true,
  },
  {
    key: "proprietor",
    ledger: "proprietor",
    title: labels.proprietorChargeSection,
    totalLabel: labels.totalProprietorBalance,
    includes: (unit) => !isRentableShopType(unit.type),
  },
  {
    key: "rent",
    ledger: "proprietor",
    title: labels.rentSection,
    totalLabel: labels.totalRentBalance,
    includes: (unit) => isRentableShopType(unit.type),
  },
];

export type LedgerSectionKey = LedgerSection["key"];

const sectionOf = (key: LedgerSectionKey): LedgerSection =>
  LEDGER_SECTIONS.find((section) => section.key === key)!;

/** The sections worth printing for this person: monthly always, مالکانه and
 *  rent only if they hold a unit of that kind — a parking renter has no مالکانه
 *  section and a store owner no rent section. */
export function visibleSections(units: PersonUnitBalance[]): LedgerSection[] {
  return LEDGER_SECTIONS.filter(
    (section) => section.key === "monthly" || units.some(section.includes)
  );
}

/** Units of this section with any charge or payment in its ledger; the rest
 *  would only add rows of zeros (a board has no monthly charge). */
export function sectionUnits(
  units: PersonUnitBalance[],
  key: LedgerSectionKey
): PersonUnitBalance[] {
  const section = sectionOf(key);
  return units.filter((unit) => {
    const figures = unit[section.ledger];
    return (
      section.includes(unit) && (figures.charge !== 0 || figures.payment !== 0)
    );
  });
}

/** The section's subtotal: its ledger summed over the units it includes. */
export function sectionTotal(
  units: PersonUnitBalance[],
  key: LedgerSectionKey
): LedgerTotals {
  const section = sectionOf(key);
  return units.filter(section.includes).reduce<LedgerTotals>(
    (sum, unit) => {
      const figures = unit[section.ledger];
      return {
        charge: sum.charge + figures.charge,
        payment: sum.payment + figures.payment,
        balance: sum.balance + figures.balance,
      };
    },
    { charge: 0, payment: 0, balance: 0 }
  );
}

/** The renter and owner shares printed under a rented unit's monthly row —
 *  empty when the unit has no renter (or the owner rents it). Labelled as on
 *  the unit balance-detail page. */
export function monthlyShareRows(
  unit: PersonUnitBalance
): Array<{ label: string; totals: LedgerTotals }> {
  const share = unit.monthlyShare;
  if (!share) return [];
  const withName = (label: string, name: string) =>
    name ? `${label} — ${name}` : label;
  return [
    { label: withName(labels.renterShareOfMonthly, share.renterName), totals: share.renter },
    { label: withName(labels.ownerShareOfMonthly, share.ownerName), totals: share.owner },
  ];
}

/** Balances here are charge − payment: a positive figure is money still owed,
 *  which is the opposite of the all-shops lists and matches this page. */
function statusOf(balance: number): string {
  if (balance > 0) return labels.statusDebtor;
  if (balance < 0) return labels.statusCreditor;
  return labels.statusSettled;
}

export function roleOf(unit: PersonUnitBalance): string {
  if (unit.isOwner && unit.isRenter) return labels.roleOwnerAndRenter;
  return unit.isOwner ? labels.roleOwner : labels.roleRenter;
}

const COLUMNS: ColumnSpec[] = [
  { header: labels.rowNumber, width: 4.5, value: (_, index) => index + 1 },
  { header: labels.plaque, width: 7, value: (unit) => unit.plaque },
  { header: labels.type, width: 9, value: (unit) => shopTypeLabel(unit.type) },
  { header: labels.personRole, width: 11, value: roleOf },
  {
    header: labels.unitTotalCharge,
    width: 14,
    value: (_, __, figures) => figures.charge,
    currency: true,
  },
  {
    header: labels.unitTotalPayment,
    width: 14,
    value: (_, __, figures) => figures.payment,
    currency: true,
  },
  {
    header: labels.personNetBalance,
    width: 14,
    value: (_, __, figures) => figures.balance,
    currency: true,
  },
  {
    header: labels.status,
    width: 9,
    value: (_, __, figures) => statusOf(figures.balance),
  },
];

const LAST_COL = COLUMNS.length;
/** The balance column — where every total is aligned. */
const BALANCE_COL = COLUMNS.length - 1;
/** How far the label of a full-width total row is merged. */
const LABEL_SPAN = COLUMNS.findIndex((column) => column.currency);

const border = (row: Row, style?: Parameters<typeof borderRow>[2]) =>
  borderRow(row, LAST_COL, style);

const fill = (row: Row, argb?: string) => fillRow(row, LAST_COL, argb);

const addBanner = (sheet: Worksheet, text: string, opts: BannerOptions) =>
  addBannerRow(sheet, LAST_COL, text, opts);

const centre = (wrap = false) =>
  ({
    horizontal: "center",
    vertical: "middle",
    wrapText: wrap,
    readingOrder: "rtl",
  }) as const;

// ── sheet building ──────────────────────────────────────────────────────────

/** Lays out four label/value pairs across the header strip, each pair taking one
 *  column for the label and one for the value. */
function addInfoStrip(
  sheet: Worksheet,
  person: PersonBalanceExcelOptions["person"]
) {
  const row = sheet.addRow([
    labels.person,
    `${person.firstName} ${person.lastName}`,
    labels.idNumber,
    person.IdNumber,
    labels.primaryPhone,
    person.phoneOne,
    labels.reportDate,
    formatPersianDate(new Date()),
  ]);
  row.height = 20;

  for (let col = 1; col <= LAST_COL; col++) {
    const cell = row.getCell(col);
    const isLabel = col % 2 === 1;
    cell.font = { name: FONT, size: 9, bold: isLabel };
    cell.alignment = centre();
    if (isLabel) {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: GREY.soft },
      };
    }
  }
  border(row);
}

function addHeaderBlock(
  sheet: Worksheet,
  { person, summary }: PersonBalanceExcelOptions
) {
  addBanner(sheet, labels.complexName, {
    height: 30,
    size: 15,
    fillColor: GREY.title,
  });
  addBanner(sheet, labels.personBalanceReportTitle, {
    height: 22,
    size: 12,
    fillColor: GREY.soft,
  });

  addInfoStrip(sheet, person);

  addBanner(
    sheet,
    `${labels.shopCount}: ${summary.unitCount} — ${labels.personDebtUnits}: ${summary.debtUnitCount}`,
    { height: 18, size: 9, fillColor: GREY.soft }
  );

  // The reader has to know these are unit figures, not the person's own slice
  // of the ledger, or the report repeats the confusion it was built to end.
  addBanner(sheet, labels.personUnitsHint, {
    height: 28,
    size: 9,
    bold: false,
    italic: true,
    fillColor: GREY.soft,
    wrap: true,
  });

  sheet.addRow([]).height = 6; // spacer
}

function addColumnHeader(sheet: Worksheet): Row {
  const row = sheet.addRow(COLUMNS.map((column) => column.header));
  row.height = 30;
  for (let col = 1; col <= LAST_COL; col++) {
    const cell = row.getCell(col);
    cell.font = { name: FONT, size: 9, bold: true };
    cell.alignment = centre(true);
  }
  fill(row, GREY.title);
  border(row);
  return row;
}

function addNote(sheet: Worksheet, text: string) {
  addBanner(sheet, text, { height: 20, size: 9, bold: false, italic: true });
}

/** Title banner, one row per unit with activity in this ledger, and the
 *  ledger's subtotal. Row numbers restart in each section. */
function addSection(
  sheet: Worksheet,
  section: LedgerSection,
  units: PersonUnitBalance[]
) {
  addBanner(sheet, section.title, { height: 22, size: 10, fillColor: GREY.soft });

  const splitRenter = section.key === "monthly";
  const rows = sectionUnits(units, section.key);
  if (rows.length === 0) {
    addNote(sheet, labels.noTransactionsInSection);
  } else {
    addUnitRows(sheet, rows, (unit) => unit[section.ledger], splitRenter);
  }

  addTotalRow(sheet, section.totalLabel, sectionTotal(units, section.key), {
    size: 9,
    fillColor: GREY.soft,
  });

  if (splitRenter && rows.some((unit) => unit.monthlyShare)) {
    addBanner(sheet, labels.exRenterShareNote, {
      height: 20,
      size: 8,
      bold: false,
      italic: true,
      fillColor: GREY.soft,
      wrap: true,
    });
  }
}

/** A renter or owner share under a unit row: number column left blank, the
 *  label across plaque/type/role, smaller italic type. */
function addShareRow(sheet: Worksheet, label: string, totals: LedgerTotals) {
  const row = sheet.addRow([
    "",
    label,
    ...Array(LABEL_SPAN - 2).fill(""),
    totals.charge,
    totals.payment,
    totals.balance,
    statusOf(totals.balance),
  ]);
  row.height = 18;
  sheet.mergeCells(row.number, 2, row.number, LABEL_SPAN);

  for (let col = 1; col <= LAST_COL; col++) {
    const cell = row.getCell(col);
    cell.font = { name: FONT, size: 8, italic: true };
    cell.alignment = centre();
    if (COLUMNS[col - 1].currency) cell.numFmt = CURRENCY_FORMAT;
  }
  border(row);
}

function addUnitRows(
  sheet: Worksheet,
  units: PersonUnitBalance[],
  pick: (unit: PersonUnitBalance) => LedgerTotals,
  splitRenter: boolean
) {
  units.forEach((unit, index) => {
    const figures = pick(unit);
    const row = sheet.addRow(
      COLUMNS.map((column) => column.value(unit, index, figures))
    );
    row.height = 20;

    for (let col = 1; col <= LAST_COL; col++) {
      const cell = row.getCell(col);
      cell.font = { name: FONT, size: 9 };
      cell.alignment = centre();
      if (COLUMNS[col - 1].currency) cell.numFmt = CURRENCY_FORMAT;
    }
    row.getCell(BALANCE_COL).font = { name: FONT, size: 9, bold: true };

    fill(row, index % 2 === 1 ? GREY.faint : undefined);
    border(row);

    if (splitRenter) {
      monthlyShareRows(unit).forEach(({ label, totals }) =>
        addShareRow(sheet, label, totals)
      );
    }
  });
}

function addTotalRow(
  sheet: Worksheet,
  label: string,
  totals: LedgerTotals,
  { size, fillColor, strong = false }: { size: number; fillColor: string; strong?: boolean }
) {
  const row = sheet.addRow([
    label,
    ...Array(LABEL_SPAN - 1).fill(""),
    totals.charge,
    totals.payment,
    totals.balance,
    statusOf(totals.balance),
  ]);
  row.height = strong ? 24 : 20;
  sheet.mergeCells(row.number, 1, row.number, LABEL_SPAN);

  for (let col = 1; col <= LAST_COL; col++) {
    const cell = row.getCell(col);
    cell.font = { name: FONT, size, bold: true };
    cell.alignment = centre();
    if (COLUMNS[col - 1].currency) cell.numFmt = CURRENCY_FORMAT;
  }

  fill(row, fillColor);
  border(row, strong ? STRONG_BORDER : undefined);
}

function addGrandTotalRow(sheet: Worksheet, summary: PersonBalanceSummary) {
  addTotalRow(
    sheet,
    labels.totalBalance,
    {
      charge: summary.totalCharge,
      payment: summary.totalPayment,
      balance: summary.balance,
    },
    { size: 10, fillColor: GREY.title, strong: true }
  );
}

/** The part of the ledger raised against this person, printed under the total so
 *  a disputed handover can be traced without a second report. */
function addOwnShareRows(sheet: Worksheet, units: PersonUnitBalance[]) {
  const ownCharge = units.reduce((sum, unit) => sum + unit.ownCharge, 0);
  const ownPayment = units.reduce((sum, unit) => sum + unit.ownPayment, 0);

  ([
    [labels.ownChargeShare, ownCharge],
    [labels.ownPaymentShare, ownPayment],
  ] as Array<[string, number]>).forEach(([label, value]) => {
    const row = sheet.addRow([]);
    row.height = 20;
    sheet.mergeCells(row.number, 1, row.number, BALANCE_COL - 1);
    row.getCell(1).value = label;
    row.getCell(1).font = { name: FONT, size: 9, bold: true };
    row.getCell(1).alignment = centre();

    const amount = row.getCell(BALANCE_COL);
    amount.value = value;
    amount.numFmt = CURRENCY_FORMAT;
    amount.font = { name: FONT, size: 9, bold: true };
    amount.alignment = centre();

    row.getCell(LAST_COL).font = { name: FONT, size: 9 };
    fill(row, GREY.soft);
    border(row);
  });
}

// ── entry point ─────────────────────────────────────────────────────────────

export const buildPersonBalanceWorkbook = async (
  options: PersonBalanceExcelOptions
): Promise<Workbook> => {
  const { workbook, sheet } = await createReportSheet(
    labels.personBalanceSheetName
  );
  sheet.columns = COLUMNS.map((column) => ({ width: column.width }));

  addHeaderBlock(sheet, options);
  const headerRow = addColumnHeader(sheet);
  if (options.units.length === 0) {
    addNote(sheet, labels.personNoUnits);
  } else {
    visibleSections(options.units).forEach((section) => {
      addSection(sheet, section, options.units);
      sheet.addRow([]).height = 6; // spacer
    });
    addGrandTotalRow(sheet, options.summary);
    addOwnShareRows(sheet, options.units);
  }

  sheet.pageSetup.printTitlesRow = `${headerRow.number}:${headerRow.number}`;
  sheet.headerFooter.oddFooter = `&C&"${FONT}"&8${labels.page} &P ${labels.pageOf} &N`;

  return workbook;
};

export const exportPersonBalanceToExcel = async (
  options: PersonBalanceExcelOptions
) => {
  const { person, fileName } = options;
  const workbook = await buildPersonBalanceWorkbook(options);
  await downloadWorkbook(
    workbook,
    fileName ?? `Person-Balance-${person.IdNumber}`
  );
};
