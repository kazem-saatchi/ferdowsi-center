"use server";

import { findPaymentsByShop as findByShop } from "@/server/payments/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findPaymentsByShop(shopId: string) {
  return adminReadAction(() => findByShop(shopId));
}
