"use server";

import { ShopAnnualChargeReferenceData } from "@/schema/chargeSchema";
import { generateAnnualReferences } from "@/server/references/generate";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function generateAnnualShopChargeReferenceList(
  data: ShopAnnualChargeReferenceData
) {
  return adminWriteAction(() => generateAnnualReferences(data));
}
