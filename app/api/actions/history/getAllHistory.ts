"use server";

import { findAllHistories } from "@/server/history/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findAllShopHistory() {
  return adminReadAction(() => findAllHistories());
}
