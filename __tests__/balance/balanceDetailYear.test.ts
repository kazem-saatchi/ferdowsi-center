import type { Charge, Payment } from "@prisma/client";
import {
  buildBalanceDetailWorkbook,
  splitLedgerByYear,
  type BalanceDetailExcelOptions,
} from "@/utils/balanceDetailExcel";
import { labels } from "@/utils/label";
import { jalaliYearOf, jalaliYearsOf } from "@/utils/localeDate";

let seq = 0;
const row = <T,>(prefix: string, iso: string, amount: number, extra: object = {}) =>
  ({
    id: `${prefix}${++seq}`,
    personId: "owner",
    personName: "مالک",
    amount,
    proprietor: false,
    date: new Date(iso),
    title: `${prefix}-${iso.slice(0, 10)}`,
    description: "",
    ...extra,
  }) as unknown as T;
const charge = (iso: string, amount: number, extra?: object) => row<Charge>("c", iso, amount, extra);
const payment = (iso: string, amount: number, extra?: object) => row<Payment>("p", iso, amount, extra);

// 1404 started on 2025-03-21, 1405 on 2026-03-21 (both Tehran).
const charges = [
  charge("2025-01-10T00:00:00Z", 1_000), // 1403
  charge("2025-06-01T00:00:00Z", 2_000), // 1404
  charge("2026-03-21T00:00:00Z", 4_000), // 1 Farvardin 1405
  charge("2026-07-01T00:00:00Z", 8_000), // 1405
];
const payments = [
  payment("2025-02-01T00:00:00Z", 500), // 1403
  payment("2026-03-20T19:00:00Z", 300), // 22:30 Tehran on the last day of 1404
  payment("2026-08-01T00:00:00Z", 1_000), // 1405
];

describe("jalaliYearOf", () => {
  it("reads the year on the Tehran calendar, not UTC", () => {
    expect(jalaliYearOf(new Date("2026-03-21T00:00:00Z"))).toBe(1405);
    // 20:30 UTC on 20 March is Tehran midnight, 1 Farvardin.
    expect(jalaliYearOf(new Date("2026-03-20T20:29:00Z"))).toBe(1404);
    expect(jalaliYearOf(new Date("2026-03-20T20:31:00Z"))).toBe(1405);
  });

  it("lists the ledger years newest first, once each", () => {
    expect(jalaliYearsOf([...charges, ...payments].map((r) => r.date))).toEqual([
      1405, 1404, 1403,
    ]);
  });
});

describe("splitLedgerByYear", () => {
  it("carries earlier years in as one opening balance and drops later ones", () => {
    const year1404 = splitLedgerByYear(charges, payments, 1404);
    expect(year1404.opening).toBe(1_000 - 500);
    expect(year1404.charges.map((c) => c.amount)).toEqual([2_000]);
    expect(year1404.payments.map((p) => p.amount)).toEqual([300]);

    const year1405 = splitLedgerByYear(charges, payments, 1405);
    expect(year1405.opening).toBe(1_000 + 2_000 - 500 - 300);
    expect(year1405.charges.map((c) => c.amount)).toEqual([4_000, 8_000]);
  });
});

async function sheetRows(options: Partial<BalanceDetailExcelOptions>) {
  const workbook = await buildBalanceDetailWorkbook({
    charges,
    payments,
    variant: "non-proprietor",
    plaque: 101,
    ...options,
  });
  const sheet = workbook.worksheets[0];
  const rows: unknown[][] = [];
  sheet.eachRow((r) => rows.push((r.values as unknown[]).slice(1)));
  return { sheet, rows, first: rows.map((r) => r[0]) };
}

describe("balance detail report for one year", () => {
  it("prints the opening line, that year's rows and the year-end balance", async () => {
    const { rows, first } = await sheetRows({ year: 1404 });

    expect(first).toContain(`${labels.balanceDetailReportTitle} 101 — ${labels.reportYearWord} 1404`);

    const opening = first.indexOf(`${labels.openingBalanceBeforeYear} 1404`);
    expect(opening).toBeGreaterThan(-1);
    expect(rows[opening][5]).toBe(500);

    const titles = rows.map((r) => r[1]);
    expect(titles).toContain("c-2025-06-01");
    expect(titles).toContain("p-2026-03-20");
    expect(titles).not.toContain("c-2025-01-10");
    expect(titles).not.toContain("c-2026-07-01");

    const total = first.indexOf(
      `${labels.totalChargeBalance} (${labels.yearEndBalanceSuffix} 1404)`
    );
    expect(rows[total][5]).toBe(500 + 2_000 - 300);
  });

  it("prints the whole ledger without an opening line when no year is picked", async () => {
    const { rows, first } = await sheetRows({});
    expect(first.some((v) => String(v).startsWith(labels.openingBalanceBeforeYear))).toBe(false);
    expect(rows[first.indexOf(labels.totalChargeBalance)][5]).toBe(
      1_000 + 2_000 + 4_000 + 8_000 - 500 - 300 - 1_000
    );
  });

  it("gives the 'all' report a year-end grand total equal to its two sections", async () => {
    const { rows, first } = await sheetRows({
      variant: "all",
      year: 1405,
      charges: [...charges, charge("2026-05-01T00:00:00Z", 50_000, { proprietor: true })],
    });
    const grand = first.indexOf(`${labels.totalBalance} (${labels.yearEndBalanceSuffix} 1405)`);
    expect(rows[grand][5]).toBe(13_200 + 50_000);
  });
});

describe("description column", () => {
  it("is printed by default", async () => {
    const { sheet, rows } = await sheetRows({});
    expect(sheet.columns).toHaveLength(7);
    expect(rows.some((r) => r.includes(labels.transactionInfo))).toBe(true);
  });

  it("is dropped, with its width given to the title, when switched off", async () => {
    const { sheet, rows } = await sheetRows({ includeDescription: false });
    expect(sheet.columns).toHaveLength(6);
    expect(rows.some((r) => r.includes(labels.transactionInfo))).toBe(false);
    expect(sheet.getColumn(2).width).toBe(28);
    const totalWidth = sheet.columns.reduce((sum, c) => sum + (c.width ?? 0), 0);
    expect(totalWidth).toBeLessThanOrEqual(92.5);
  });
});
