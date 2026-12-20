"use server";

import { AddAnnualChargeAllShopsData } from "@/schema/chargeSchema";
import { createAnnualProprietorCharges } from "@/server/charges/generate";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addAnnualChargeToAllShops(
  data: AddAnnualChargeAllShopsData
) {
  return adminWriteAction(() => createAnnualProprietorCharges(data));
}
