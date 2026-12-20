"use server";

import { AddChargeByShopData } from "@/schema/chargeSchema";
import { createChargeByShop } from "@/server/charges/generate";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addChargeByShop(data: AddChargeByShopData) {
  return adminWriteAction(() => createChargeByShop(data));
}
