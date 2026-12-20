"use server";

import { EndShopRenterData } from "@/schema/shopSchema";
import { endShopRental } from "@/server/shops/occupancy";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function endShopRenterId(data: EndShopRenterData) {
  return adminWriteAction(() => endShopRental(data));
}
