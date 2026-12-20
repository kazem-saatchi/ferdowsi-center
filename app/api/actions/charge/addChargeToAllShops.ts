"use server";

import { AddChargeAllShopsData } from "@/schema/chargeSchema";
import { createMonthlyChargesForAllShops } from "@/server/charges/generate";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addChargeToAllShops(data: AddChargeAllShopsData) {
  return adminWriteAction(() => createMonthlyChargesForAllShops(data));
}
