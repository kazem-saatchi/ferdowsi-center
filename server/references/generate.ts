// Rebuilding the charge references from the forms on the generate pages.
// Called by the actions in app/api/actions/reference, which add the session
// and role check. Each rebuild replaces its whole list in one transaction.

import { db } from "@/lib/db";
import {
  ShopAnnualChargeReferenceData,
  ShopAnnualChargeReferenceSchema,
  ShopChargeReferenceData,
  ShopChargeReferenceSchema,
} from "@/schema/chargeSchema";
import { currentJalaliYear } from "@/utils/localeDate";
import { successMSG } from "@/utils/messages";
import { RENT_ONLY_SHOP_TYPES } from "@/utils/shopType";
import { Prisma, Shop } from "@prisma/client";
import { ZodType } from "zod";

export interface GenerateReferencesResponse {
  message: string;
  chargesCreated: number;
}

const NO_UNITS = "هیچ واحد فعالی برای ساخت لیست مرجع پیدا نشد.";

/** Every message the schema reports, joined, as the forms show it. */
function parseForm<T>(schema: ZodType<T>, data: unknown): T {
  const validation = schema.safeParse(data);
  if (!validation.success) {
    throw new Error(validation.error.errors.map((err) => err.message).join(", "));
  }
  return validation.data;
}

const storesAndOffices = {
  where: { OR: [{ type: "OFFICE" as const }, { type: "STORE" as const }] },
  orderBy: { plaque: "asc" as const },
};

/** One reference row for a unit: its identity copied from the unit, the
 *  amounts given, and which list it belongs to. */
function referenceRow(
  shop: Pick<Shop, "id" | "plaque" | "area" | "type">,
  year: number,
  amounts: { constantAmount: number; metricAmount: number; totalAmount: number },
  list: { proprietor?: boolean; forRent?: boolean } = {}
): Prisma.ShopChargeReferenceCreateManyInput {
  return {
    shopId: shop.id,
    plaque: shop.plaque,
    area: shop.area,
    ...amounts,
    year,
    ...list,
    shopType: shop.type,
  };
}

/** A unit's fixed amount, as entered on the unit (kiosk charge, rent). */
const fixedAmount = (totalAmount: number | null) => ({
  constantAmount: 0,
  metricAmount: 0,
  totalAmount: totalAmount ?? 0,
});

const RENT = { proprietor: true, forRent: true };

/**
 * The monthly references of stores and offices, from the form's constant and
 * per-metre amounts; the kiosks' monthly charge from each kiosk's own
 * ChargeAmount; and the rent references of every rented-out unit from its
 * RentAmount.
 */
export async function generateMonthlyAndRentReferences(
  data: ShopChargeReferenceData
): Promise<GenerateReferencesResponse> {
  const { officeConst, officeMetric, storeConst, storeMetric, savingPercent } =
    parseForm(ShopChargeReferenceSchema, data);

  const shopsList = await db.shop.findMany(storesAndOffices);
  const kioskList = await db.shop.findMany({
    where: { type: "KIOSK" },
    orderBy: { plaque: "asc" },
  });
  // Parking, board and storage units: billed rent only, from RentAmount.
  const rentOnlyList = await db.shop.findMany({
    where: { type: { in: [...RENT_ONLY_SHOP_TYPES] } },
    orderBy: { plaque: "asc" },
  });

  if (shopsList.length === 0) {
    throw new Error(NO_UNITS);
  }

  const year = currentJalaliYear().toNumber;

  const shopChargeList = shopsList.map((shop) => {
    const constantAmount = shop.type === "STORE" ? storeConst : officeConst;
    const metricAmount = shop.type === "STORE" ? storeMetric : officeMetric;
    return referenceRow(shop, year, {
      constantAmount,
      metricAmount,
      totalAmount:
        Math.round(
          ((shop.area * metricAmount + constantAmount) * (1 + savingPercent / 100)) /
            100000
        ) * 100000,
    });
  });

  const rows = [
    ...shopChargeList,
    ...kioskList.map((shop) =>
      referenceRow(shop, year, fixedAmount(shop.ChargeAmount), { proprietor: false })
    ),
    ...kioskList.map((shop) =>
      referenceRow(shop, year, fixedAmount(shop.RentAmount), RENT)
    ),
    ...rentOnlyList.map((shop) =>
      referenceRow(shop, year, fixedAmount(shop.RentAmount), RENT)
    ),
  ];

  // A unit holds one proprietor reference (shopId + proprietor is unique). A
  // unit that was a store or office and is now rented out may still hold its
  // old annual one, which would collide with the new rent reference and fail
  // the whole rebuild, so it goes too.
  const rentUnitIds = [...kioskList, ...rentOnlyList].map((shop) => shop.id);

  await db.$transaction(async (prisma) => {
    await prisma.shopChargeReference.deleteMany({
      where: {
        OR: [
          { proprietor: false },
          { proprietor: true, forRent: true },
          { proprietor: true, shopId: { in: rentUnitIds } },
        ],
      },
    });
    await prisma.shopChargeReference.createMany({ data: rows });
  });

  return {
    message: successMSG.chargesCreated,
    chargesCreated: shopChargeList.length,
  };
}

/** The مالکانه references of stores and offices: area × the form's per-metre
 *  amount, floored to 100,000 rials. */
export async function generateAnnualReferences(
  data: ShopAnnualChargeReferenceData
): Promise<GenerateReferencesResponse> {
  const { officeMetric, storeMetric } = parseForm(
    ShopAnnualChargeReferenceSchema,
    data
  );

  const shopsList = await db.shop.findMany(storesAndOffices);

  if (shopsList.length === 0) {
    throw new Error(NO_UNITS);
  }

  // Jalali, like the monthly references beside it on the reference page.
  const year = currentJalaliYear().toNumber;
  const rows = shopsList.map((shop) => {
    const metricAmount = shop.type === "STORE" ? storeMetric : officeMetric;
    return referenceRow(
      shop,
      year,
      {
        constantAmount: 0,
        metricAmount,
        totalAmount: Math.floor((shop.area * metricAmount) / 100000) * 100000,
      },
      { proprietor: true, forRent: false }
    );
  });

  await db.$transaction(async (prisma) => {
    await prisma.shopChargeReference.deleteMany({
      where: {
        shopId: { in: shopsList.map((shop) => shop.id) },
        proprietor: true,
      },
    });
    await prisma.shopChargeReference.createMany({ data: rows });
  });

  return { message: successMSG.chargesCreated, chargesCreated: rows.length };
}
