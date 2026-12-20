"use server";

import { UpdateShopRenterData } from "@/schema/shopSchema";
import { changeShopRenter } from "@/server/shops/occupancy";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function updateShopRenterId(data: UpdateShopRenterData) {
  return adminWriteAction(() => changeShopRenter(data));
}
