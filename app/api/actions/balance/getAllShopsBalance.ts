"use server";

import { findAllShopsBalance } from "@/server/balances/lists";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findBalanceAllShops(proprietor: boolean) {
  return adminReadAction(() => findAllShopsBalance(proprietor));
}
