// Unit reads. Called by the actions in app/api/actions/shop, which add the
// session check; the per-unit access check is here.

import { db } from "@/lib/db";
import { SafePerson } from "@/schema/personSchema";
import { errorMSG, successMSG } from "@/utils/messages";
import { Shop } from "@prisma/client";
import { assertCanViewShop } from "./access";

export async function findAllShops(): Promise<{ shops: Shop[]; message: string }> {
  const shops = await db.shop.findMany({ orderBy: { plaque: "asc" } });
  return { message: successMSG.shopsFound, shops };
}

export async function findShopById(
  id: string,
  viewer: SafePerson
): Promise<{ shop: Shop; message: string }> {
  const shop = await db.shop.findUnique({ where: { id } });
  if (!shop) {
    throw new Error(errorMSG.shopIdNotFound);
  }

  assertCanViewShop(shop, viewer);

  return { message: successMSG.shopIdFound, shop };
}
