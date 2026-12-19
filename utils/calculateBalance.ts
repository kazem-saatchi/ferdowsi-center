import { db } from "@/lib/db";
import {
  PersonBalanceByShopData,
  ShopBalanceData,
  ShopsBalanceData,
} from "@/schema/balanceSchema";
import { Charge, Payment, ShopType } from "@prisma/client";
import { buildRentBalanceRows, RentBalanceData } from "./rentBalance";
import { RENT_ONLY_SHOP_TYPES } from "./shopType";

export interface ShopBalanceResponce {
  chargeList: Charge[];
  paymentList: Payment[];
  shopBalance: ShopBalanceData;
}

//-------------Calculate-Shop-Balance-------------

export async function calculateShopBalance({
  plaque,
  shopId,
}: {
  shopId: string;
  plaque: number;
}): Promise<ShopBalanceResponce> {
  // Get Shop Charges List
  const chargeList = await db.charge.findMany({
    where: { shopId: shopId },
    orderBy: [{ date: "desc" }],
  });

  // Get Payment List
  const paymentList = await db.payment.findMany({
    where: { shopId: shopId },
    orderBy: { date: "desc" },
  });

  const totalCharge = chargeList.reduce(
    (total, charge) => total + charge.amount,
    0
  );

  const totalPayment = paymentList.reduce(
    (total, payment) => total + payment.amount,
    0
  );

  const totalChargeMonthly = chargeList
    .filter((charge) => !charge.proprietor)
    .reduce((total, charge) => total + charge.amount, 0);

  const totalChargeYearly = chargeList
    .filter((charge) => charge.proprietor)
    .reduce((total, charge) => total + charge.amount, 0);

  const totalPaymentMonthly = paymentList
    .filter((payment) => !payment.proprietor)
    .reduce((total, payment) => total + payment.amount, 0);

  const totalPaymentYearly = paymentList
    .filter((payment) => payment.proprietor)
    .reduce((total, payment) => total + payment.amount, 0);

  return {
    chargeList,
    paymentList,
    shopBalance: {
      plaque,
      shopId,
      totalCharge,
      totalPayment,
      balance: totalCharge - totalPayment,
      totalChargeMonthly,
      totalChargeYearly,
      totalPaymentMonthly,
      totalPaymentYearly,
    },
  };
}

export async function calculatePersonBalanceByShop({
  personId,
  personName,
  shopId,
  plaque,
}: {
  personId: string;
  personName: string;
  shopId: string;
  plaque: number;
}): Promise<PersonBalanceByShopData> {
  // Fetch charges and payments for the shop
  const [chargeList, paymentList] = await Promise.all([
    db.charge.findMany({
      where: { shopId, personId },
      orderBy: [{ date: "desc" }],
    }),
    db.payment.findMany({
      where: { shopId, personId },
      orderBy: { date: "desc" },
    }),
  ]);

  const totalCharge = chargeList.reduce(
    (total, charge) => total + charge.amount,
    0
  );

  const totalPayment = paymentList.reduce(
    (total, payment) => total + payment.amount,
    0
  );

  return {
    plaque,
    shopId,
    personId,
    personName,
    totalCharge,
    totalPayment,
    balance: totalCharge - totalPayment,
  };
}

// DEPRECATED: This function is no longer used.
// Calculations have been moved to client-side.
// See: app/(routes)/admin/(balance)/all-shops-monthly-balance/page.tsx
// and utils/calculateBalanceClient.ts
export async function calculateAllShopMonthlyBalance(
  proprietor: boolean,
  skip?: number,
  take?: number
): Promise<{ results: ShopsBalanceData[]; totalCount: number }> {
  const BATCH_SIZE = 10;

  // only claculate monthly charge for store, office, kiosk
  // only claculate yearly charge for store, office
  const shopType: ShopType[] = proprietor
    ? ["STORE", "OFFICE"]
    : ["STORE", "OFFICE", "KIOSK"];

  const whereClause = { type: { in: shopType } };

  // Get total count of shops
  const totalCount = await db.shop.count({
    where: whereClause,
  });

  // Fetch shops with pagination if skip/take provided
  const queryOptions: any = {
    where: whereClause,
    orderBy: { plaque: "asc" },
  };

  if (skip !== undefined) {
    queryOptions.skip = skip;
  }

  if (take !== undefined) {
    queryOptions.take = take;
  }

  const allShops = await db.shop.findMany(queryOptions);
  const results: ShopsBalanceData[] = [];

  for (let i = 0; i < allShops.length; i += BATCH_SIZE) {
    const batch = allShops.slice(i, i + BATCH_SIZE);

    const batchResults = await db.$transaction(
      async (tx) => {
        return Promise.all(
          batch.map(async (shop) => {
            const [charges, payments] = await Promise.all([
              tx.charge.aggregate({
                where: { shopId: shop.id, proprietor },
                _sum: { amount: true },
              }),
              tx.payment.aggregate({
                where: { shopId: shop.id, proprietor },
                _sum: { amount: true },
              }),
            ]);

            return {
              plaque: shop.plaque,
              balance: (payments._sum.amount || 0) - (charges._sum.amount || 0),
              ownerName: shop.ownerName,
              renterName: shop.renterName,
            };
          })
        );
      },
      {
        maxWait: 10000,
        timeout: 30000,
      }
    );

    results.push(...batchResults);
  }

  return { results, totalCount };
}

export async function calculateAllRentsBalance(): Promise<RentBalanceData[]> {
  // BOARD (تابلو), PARKING and STORAGE (انبار) are rented out by the building
  // management and are billed only as rent, so they get their own list. KIOSK
  // is deliberately not here: it carries a monthly charge as well as rent, so
  // it stays in the all-shops views until that split is designed.
  const shopType: ShopType[] = [...RENT_ONLY_SHOP_TYPES];

  // Four queries for every unit rather than a few per unit. On these types
  // `proprietor` marks rent owed by the occupant, not a مالکانه levy.
  const [shops, chargeSums, paymentSums, references] = await Promise.all([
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
      where: { proprietor: true, forRent: true, shop: { type: { in: shopType } } },
      select: { shopId: true, totalAmount: true },
    }),
  ]);

  return buildRentBalanceRows(shops, chargeSums, paymentSums, references);
}
