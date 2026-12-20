"use server";

import { UpdateShopStatusData } from "@/schema/shopSchema";
import { changeShopStatus } from "@/server/shops/occupancy";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function updateShopStatus(data: UpdateShopStatusData) {
  return adminWriteAction(() => changeShopStatus(data));
}
