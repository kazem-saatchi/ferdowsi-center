"use server";

import { AddChargeByAmountToShopListData } from "@/schema/chargeSchema";
import { createChargeByAmountForShops } from "@/server/charges/generate";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addChargeByAmountToShopList(
  data: AddChargeByAmountToShopListData
) {
  return adminWriteAction(() => createChargeByAmountForShops(data));
}
