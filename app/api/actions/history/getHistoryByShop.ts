"use server";

import { findHistoriesByShop } from "@/server/history/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findHistoryByShop(shopId: string) {
  return adminReadAction(() => findHistoriesByShop(shopId));
}
