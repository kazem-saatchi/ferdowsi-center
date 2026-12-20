"use server";

import { findShopById as findById } from "@/server/shops/queries";
import { handleServerAction } from "@/utils/handleServerAction";

/** Open to the unit's owner and renter as well as staff; the check is in
 *  findShopById. */
export default async function findShopById(id: string) {
  return handleServerAction((user) => findById(id, user));
}
