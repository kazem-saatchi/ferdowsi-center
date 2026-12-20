"use server";

import { AddShopData } from "@/schema/shopSchema";
import { createShop } from "@/server/shops/edit";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addShop(data: AddShopData) {
  return adminWriteAction(() => createShop(data));
}
