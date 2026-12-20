// The balance lists: every unit of a kind with its balance. Called by the
// actions in app/api/actions/balance, which add the session and role check.

import { db } from "@/lib/db";
import { ShopBalanceDetails } from "@/schema/balanceSchema";
import { BALANCE_BUCKETS } from "@/utils/dashboardStats";
import { successMSG } from "@/utils/messages";
import { buildRentBalanceRows, RentBalanceData } from "@/utils/rentBalance";
import { RENT_ONLY_SHOP_TYPES } from "@/utils/shopType";
import { ShopType } from "@prisma/client";
import { lastBankTransactionDate } from "./statement";

export interface FindAllShopsBalanceResponse {
  success: boolean;
  message: string;
  shopsData: ShopBalanceDetails[];
  totalCount: number;
  /** Newest bank statement row in the database. Reports print it so the reader
   *  knows payments made after that date are not reflected yet. */
  lastBankTransactionDate?: Date;
}

/** The monthly or the مالکانه list of STORE, OFFICE and KIOSK units, with each
 *  unit's balance split between its current renter and its owner. */
export async function findAllShopsBalance(
  proprietor: boolean
): Promise<FindAllShopsBalanceResponse> {
  // KIOSK pays a monthly charge AND a proprietor charge, on a different cadence
  // than STORE/OFFICE (which pay proprietor once a year). It is included in
  // both views for now; where it really belongs is still an open question.
  const types = proprietor
    ? BALANCE_BUCKETS.proprietor.types
    : BALANCE_BUCKETS.monthly.types;
  const shopWhere = { type: { in: types } };

  // Three queries for every shop, not two per shop. Postgres does the summing,
  // so we ship one row per (shop, person) pair instead of one row per charge.
  // These are read-only aggregates: no transaction, so no pooled connection is
  // held open while the batch runs.
  const [shops, chargeSums, paymentSums, lastBankDate] = await Promise.all([
    db.shop.findMany({
      where: shopWhere,
      orderBy: { plaque: "asc" },
      select: {
        id: true,
        plaque: true,
        ownerName: true,
        renterName: true,
        renterId: true,
      },
    }),
    db.charge.groupBy({
      by: ["shopId", "personId"],
      where: { proprietor, shop: shopWhere },
      _sum: { amount: true },
    }),
    db.payment.groupBy({
      by: ["shopId", "personId"],
      where: { proprietor, shop: shopWhere },
      _sum: { amount: true },
    }),
    lastBankTransactionDate(),
  ]);

  const totals = new Map(
    shops.map((shop) => [
      shop.id,
      { renterId: shop.renterId, total: 0, renter: 0 },
    ])
  );

  /** Adds each (shop, person) sum to its shop, and to the renter's share when
   *  it was booked to the current renter. Charges go in negative. */
  const add = (
    rows: { shopId: string; personId: string; _sum: { amount: number | null } }[],
    sign: 1 | -1
  ) => {
    for (const row of rows) {
      const shopTotals = totals.get(row.shopId);
      if (!shopTotals) continue;
      const amount = sign * (row._sum.amount ?? 0);
      shopTotals.total += amount;
      if (shopTotals.renterId && row.personId === shopTotals.renterId) {
        shopTotals.renter += amount;
      }
    }
  };
  add(chargeSums, -1);
  add(paymentSums, 1);

  const shopsData: ShopBalanceDetails[] = shops.map((shop) => {
    const { total, renter } = totals.get(shop.id)!;

    return {
      plaque: shop.plaque,
      ownerName: shop.ownerName,
      renterName: shop.renterName,
      totalBalance: total,
      // Debt follows the shop: anything not booked to the CURRENT renter is the
      // owner's, including a departed renter's arrears and a previous owner's.
      ownerBalance: total - renter,
      renterBalance: shop.renterId ? renter : 0,
    };
  });

  return {
    success: true,
    message: successMSG.balancesFound,
    shopsData,
    totalCount: shopsData.length,
    lastBankTransactionDate: lastBankDate,
  };
}

export interface FindRentsBalanceResponse {
  success: boolean;
  message: string;
  shopsBalance?: RentBalanceData[];
  /** Newest bank statement row in the database. Reports print it so the reader
   *  knows payments made after that date are not reflected yet. */
  lastBankTransactionDate?: Date;
}

/** The rent list: parking, board and storage units. */
export async function findAllRentsBalance(): Promise<FindRentsBalanceResponse> {
  // BOARD (تابلو), PARKING and STORAGE (انبار) are rented out by the building
  // management and are billed only as rent, so they get their own list. KIOSK
  // is deliberately not here: it carries a monthly charge as well as rent, so
  // it stays in the all-shops views until that split is designed.
  const shopType: ShopType[] = [...RENT_ONLY_SHOP_TYPES];

  // Four queries for every unit rather than a few per unit. On these types
  // `proprietor` marks rent owed by the occupant, not a مالکانه levy.
  const [shops, chargeSums, paymentSums, references, lastBankDate] =
    await Promise.all([
      db.shop.findMany({
        where: { type: { in: shopType } },
        orderBy: { plaque: "asc" },
        select: {
          id: true,
          plaque: true,
          type: true,
          ownerName: true,
          renterName: true,
          RentAmount: true,
          rentDate: true,
        },
      }),
      db.charge.groupBy({
        by: ["shopId"],
        where: { proprietor: true, shop: { type: { in: shopType } } },
        _sum: { amount: true },
        _max: { date: true },
      }),
      db.payment.groupBy({
        by: ["shopId"],
        where: { proprietor: true, shop: { type: { in: shopType } } },
        _sum: { amount: true },
        _max: { date: true },
      }),
      // The same reference the rent generator bills from (one per unit, since
      // shopId + proprietor is unique).
      db.shopChargeReference.findMany({
        where: {
          proprietor: true,
          forRent: true,
          shop: { type: { in: shopType } },
        },
        select: { shopId: true, totalAmount: true },
      }),
      lastBankTransactionDate(),
    ]);

  return {
    success: true,
    message: successMSG.balancesFound,
    shopsBalance: buildRentBalanceRows(shops, chargeSums, paymentSums, references),
    lastBankTransactionDate: lastBankDate,
  };
}
