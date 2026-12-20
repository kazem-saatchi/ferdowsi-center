"use server";

import { GetChargeByShopData } from "@/schema/chargeSchema";
import { findChargesByShop as findByShop } from "@/server/charges/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findChargesByShop(data: GetChargeByShopData) {
  return adminReadAction(() => findByShop(data));
}
