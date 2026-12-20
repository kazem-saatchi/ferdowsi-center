"use server";

import { UpdateShopOwnerData } from "@/schema/shopSchema";
import { changeShopOwner } from "@/server/shops/occupancy";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function updateShopOwnerId(data: UpdateShopOwnerData) {
  return adminWriteAction(() => changeShopOwner(data));
}
