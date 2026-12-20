"use server";

import { findPersonsByShop } from "@/server/persons/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findPersonByShop(shopId: string) {
  return adminReadAction(() => findPersonsByShop(shopId));
}
