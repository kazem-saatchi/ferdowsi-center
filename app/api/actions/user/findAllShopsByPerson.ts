"use server";

import { findMyShops } from "@/server/persons/self";
import { handleServerAction } from "@/utils/handleServerAction";

export default async function findAllShopsByPerson() {
  return handleServerAction((user) => findMyShops(user));
}
