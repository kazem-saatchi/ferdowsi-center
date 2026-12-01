import type { Charge, Payment } from "@prisma/client";
import {
  calculateMonthlyShare,
  calculateRentShare,
} from "@/utils/monthlyChargeShare";
import { buildBalanceDetailWorkbook } from "@/utils/balanceDetailExcel";
import { labels } from "@/utils/label";

const RENTER = "renter";
const PREVIOUS = "previous";
const OWNER = "owner";

let seq = 0;
const charge = (personId: string, amount: number, proprietor: boolean): Charge =>
  ({
    id: `c${++seq}`,
    personId,
    amount,
    proprietor,
    date: new Date(2026, 0, seq),
    title: "",
    personName: personId,
    description: "",
  }) as unknown as Charge;

const payment = (personId: string, amount: number, proprietor: boolean): Payment =>
  ({
    id: `p${++seq}`,
    personId,
    amount,
    proprietor,
    date: new Date(2026, 0, seq),
    title: "",
    personName: personId,
    description: "",
  }) as unknown as Payment;

// Plaque 3001 in miniature: rent only (proprietor rows), part of it run up by a
// previous renter, plus a zero opening-balance row on the monthly side.
const parkingCharges = [
  charge(PREVIOUS, 0, false),
  charge(PREVIOUS, 5_000_000, true),
  charge(PREVIOUS, 5_000_000, true),
  charge(RENTER, 5_000_000, true),
  charge(RENTER, 5_000_000, true),
  charge(RENTER, 5_000_000, true),
];
const parkingPayments = [payment(RENTER, 2_000_000, true)];

describe("calculateRentShare", () => {
  it("splits rent between the current renter and previous renters", () => {
    expect(calculateRentShare(parkingCharges, parkingPayments, RENTER)).toEqual({
      renter: 13_000_000,
      previousRenters: 10_000_000,
      total: 23_000_000,
    });
  });

  it("puts all rent on previous renters when the unit is vacant", () => {
    expect(calculateRentShare(parkingCharges, parkingPayments, null)).toEqual({
      renter: 0,
      previousRenters: 23_000_000,
      total: 23_000_000,
    });
  });

  it("ignores monthly rows", () => {
    const share = calculateRentShare(
      [charge(RENTER, 900, false)],
      [payment(RENTER, 100, false)],
      RENTER
    );
    expect(share).toEqual({ renter: 0, previousRenters: 0, total: 0 });
  });

  it("leaves the monthly split unchanged: ex-renter debt falls to the owner", () => {
    const share = calculateMonthlyShare(
      [
        charge(RENTER, 700, false),
        charge(PREVIOUS, 200, false),
        charge(OWNER, 100, false),
        charge(RENTER, 5_000, true),
      ],
      [payment(RENTER, 400, false)],
      RENTER
    );
    expect(share).toEqual({ renter: 300, owner: 300, total: 600 });
  });
});

describe("balance detail workbook on a parking unit", () => {
  async function rowsOf(variant: "all" | "proprietor") {
    const workbook = await buildBalanceDetailWorkbook({
      charges: parkingCharges,
      payments: parkingPayments,
      variant,
      plaque: 3001,
      renterId: RENTER,
      renterName: "بهنام",
      ownerName: "مجتمع",
      shopType: "PARKING",
    });
    const rows: unknown[][] = [];
    workbook.worksheets[0].eachRow((row) => {
      rows.push((row.values as unknown[]).slice(1));
    });
    return rows;
  }

  it("labels the proprietor side as rent and prints the rent split under it", async () => {
    const rows = await rowsOf("all");
    const first = rows.map((row) => row[0]);

    expect(first).toContain(labels.rentSection);
    expect(first).not.toContain(labels.proprietorChargeSection);
    expect(first).not.toContain(labels.totalProprietorBalance);

    const total = first.indexOf(labels.totalRentBalance);
    expect(total).toBeGreaterThan(-1);
    expect(rows[total + 1][0]).toBe(`${labels.renterShareOfMonthly} — بهنام`);
    expect(rows[total + 1][5]).toBe(13_000_000);
    expect(rows[total + 2][0]).toBe(labels.previousRentersShareOfRent);
    expect(rows[total + 2][5]).toBe(10_000_000);
    expect(rows[total + 3][0]).toBe(labels.previousRentersRentNote);

    // A rent-only unit has no monthly charge to split.
    expect(first).not.toContain(labels.exRenterShareNote);
  });

  it("prints the rent split on the rent-only report too", async () => {
    const rows = await rowsOf("proprietor");
    const first = rows.map((row) => row[0]);
    expect(first).toContain(labels.previousRentersShareOfRent);
  });
});
