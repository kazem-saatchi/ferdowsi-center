"use server";

import { findAllShops as findAll } from "@/server/shops/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findAllShops() {
  return adminReadAction(() => findAll());
}
