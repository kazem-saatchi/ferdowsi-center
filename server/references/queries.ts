// Reading the charge references: the per-unit amounts the monthly, rent and
// annual charge runs bill from. Called by the action in
// app/api/actions/reference, which adds the session and role check.

import { db } from "@/lib/db";
import { successMSG } from "@/utils/messages";
import { RENTABLE_SHOP_TYPES } from "@/utils/shopType";
import { ShopChargeReference, ShopType } from "@prisma/client";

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
