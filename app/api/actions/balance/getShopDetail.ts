"use server";

import { getShopFinancialDetail } from "@/server/balances/shop";
import { handleServerAction } from "@/utils/handleServerAction";

/** Open to the unit's owner and renter as well as staff; the check is in
 *  getShopFinancialDetail. */
export default async function getShopFinancialDetails(shopId: string) {
  return handleServerAction((user) => getShopFinancialDetail(shopId, user));
}
