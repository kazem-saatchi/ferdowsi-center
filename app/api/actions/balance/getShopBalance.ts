"use server";

import { GetChargeByShopData } from "@/schema/chargeSchema";
import { getShopBalance } from "@/server/balances/shop";
import { handleServerAction } from "@/utils/handleServerAction";

/** Open to the unit's owner and renter as well as staff; the check is in
 *  getShopBalance. */
export default async function findBalanceByShop(data: GetChargeByShopData) {
  return handleServerAction((user) => getShopBalance(data, user));
}
