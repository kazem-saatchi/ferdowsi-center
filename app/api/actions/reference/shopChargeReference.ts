"use server";

import { ShopChargeReferenceData } from "@/schema/chargeSchema";
import { generateMonthlyAndRentReferences } from "@/server/references/generate";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function generateShopChargeReferenceList(
  data: ShopChargeReferenceData
) {
  return adminWriteAction(() => generateMonthlyAndRentReferences(data));
}
