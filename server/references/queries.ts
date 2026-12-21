// Reading the charge references: the per-unit amounts the monthly, rent and
// annual charge runs bill from. Called by the action in
// app/api/actions/reference, which adds the session and role check.

import { db } from "@/lib/db";
import { successMSG } from "@/utils/messages";
import { RENTABLE_SHOP_TYPES } from "@/utils/shopType";
import { ShopChargeReference, ShopType } from "@prisma/client";
import { monthlyTotal } from "./amounts";

export interface FindChargeReferencesResponse {
  success: boolean;
  message: string;
  chargeList?: ShopChargeReference[];
  rentList?: ShopChargeReference[];
  annualChargeList?: ShopChargeReference[];
}

export async function findAllChargeReferences(): Promise<FindChargeReferencesResponse> {
  const [chargeList, rentList, annualChargeList] = await Promise.all([
    db.shopChargeReference.findMany({
      where: {
        proprietor: false,
        shopType: { in: [ShopType.STORE, ShopType.OFFICE, ShopType.KIOSK] },
      },
      orderBy: { plaque: "asc" },
    }),
    db.shopChargeReference.findMany({
      where: {
        proprietor: true,
        forRent: true,
        shopType: { in: [...RENTABLE_SHOP_TYPES] },
      },
      orderBy: { plaque: "asc" },
    }),
    db.shopChargeReference.findMany({
      where: {
        proprietor: true,
        forRent: false,
        shopType: { in: [ShopType.STORE, ShopType.OFFICE] },
      },
      orderBy: { plaque: "asc" },
    }),
  ]);

  return {
    success: true,
    message: successMSG.chargesFound,
    chargeList,
    rentList,
    annualChargeList,
  };
}

//------------------------------------------------------------------------------
// The values the current references were built from, to start the generate
// forms with: rebuilding to add one unit should not mean retyping every
// amount, where one typo re-prices every store and office.

type MonthlyInputs = {
  storeConst: number | null;
  storeMetric: number | null;
  officeConst: number | null;
  officeMetric: number | null;
  /** Not stored: the one percent that reproduces every stored total, if any. */
  savingPercent: number | null;
};

export interface ReferenceInputs {
  monthly: MonthlyInputs;
  annual: { storeMetric: number | null; officeMetric: number | null };
}

type InputSource = Pick<
  ShopChargeReference,
  "shopType" | "proprietor" | "forRent" | "area" | "constantAmount" | "metricAmount" | "totalAmount"
>;

/** The value every row shares, or null when they disagree or there are none. */
function sharedValue(values: number[]): number | null {
  return values.length > 0 && values.every((value) => value === values[0])
    ? values[0]
    : null;
}

/** Saving percents tried, in half-percent steps from −50 to 100. */
const SAVING_STEPS = Array.from({ length: 301 }, (_, i) => (i - 100) / 2);

export function inferReferenceInputs(references: InputSource[]): ReferenceInputs {
  const of = (type: ShopType, proprietor: boolean) =>
    references.filter(
      (ref) => ref.shopType === type && ref.proprietor === proprietor && !ref.forRent
    );
  const stores = of(ShopType.STORE, false);
  const offices = of(ShopType.OFFICE, false);

  const monthly: MonthlyInputs = {
    storeConst: sharedValue(stores.map((ref) => ref.constantAmount)),
    storeMetric: sharedValue(stores.map((ref) => ref.metricAmount)),
    officeConst: sharedValue(offices.map((ref) => ref.constantAmount)),
    officeMetric: sharedValue(offices.map((ref) => ref.metricAmount)),
    savingPercent: null,
  };

  const monthlyRefs = [...stores, ...offices];
  const amountsKnown =
    monthly.storeConst !== null &&
    monthly.storeMetric !== null &&
    monthly.officeConst !== null &&
    monthly.officeMetric !== null;
  if (amountsKnown) {
    const fitting = SAVING_STEPS.filter((percent) =>
      monthlyRefs.every(
        (ref) =>
          monthlyTotal(ref.area, ref.metricAmount, ref.constantAmount, percent) ===
          ref.totalAmount
      )
    );
    // Only a single fit is trusted; several mean the totals cannot tell.
    monthly.savingPercent = fitting.length === 1 ? fitting[0] : null;
  }

  return {
    monthly,
    annual: {
      storeMetric: sharedValue(of(ShopType.STORE, true).map((ref) => ref.metricAmount)),
      officeMetric: sharedValue(of(ShopType.OFFICE, true).map((ref) => ref.metricAmount)),
    },
  };
}

export async function findReferenceInputs(): Promise<ReferenceInputs> {
  const references = await db.shopChargeReference.findMany({
    where: {
      shopType: { in: [ShopType.STORE, ShopType.OFFICE] },
      forRent: false,
    },
    select: {
      shopType: true,
      proprietor: true,
      forRent: true,
      area: true,
      constantAmount: true,
      metricAmount: true,
      totalAmount: true,
    },
  });
  return inferReferenceInputs(references);
}
