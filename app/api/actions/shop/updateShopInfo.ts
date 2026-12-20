"use server";

import { UpdateShopInfoData } from "@/schema/shopSchema";
import { updateShopInfo as update } from "@/server/shops/edit";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function updateShopInfo(data: UpdateShopInfoData) {
  return adminWriteAction(() => update(data));
}
