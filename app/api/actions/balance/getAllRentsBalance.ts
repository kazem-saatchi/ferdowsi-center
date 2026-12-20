"use server";

import { findAllRentsBalance } from "@/server/balances/lists";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findRentBalanceAllShops() {
  return adminReadAction(() => findAllRentsBalance());
}
