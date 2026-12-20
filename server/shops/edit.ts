// Adding a unit and changing its details. Called by the actions in
// app/api/actions/shop, which add the session and role check.

import { db } from "@/lib/db";
import {
  AddShopData,
  addShopSchema,
  UpdateShopInfoData,
  updateShopInfoSchema,
} from "@/schema/shopSchema";
import { parseOrThrow } from "@/server/validation";
import { errorMSG, successMSG } from "@/utils/messages";
import { ShopType } from "@prisma/client";
import { createStartingHistory } from "./history";

const fullName = (person: { firstName: string; lastName: string }) =>
  `${person.firstName} ${person.lastName}`;

/** A new unit with its owner and optional renter, and its starting history. */
export async function createShop(
  data: AddShopData
): Promise<{ shopId: string; plaque: number; message: string }> {
  const input = parseOrThrow(addShopSchema, data);

  const existingShop = await db.shop.findUnique({
    where: { plaque: input.plaque },
    select: { id: true },
  });
  if (existingShop) {
    throw new Error(errorMSG.duplicatePlaque);
  }

  const owner = await db.person.findUnique({
    where: { id: input.ownerId },
    select: { firstName: true, lastName: true },
  });
  if (!owner) {
    throw new Error(errorMSG.ownerNotFound);
  }

  let renter = null;
  if (input.renterId) {
    renter = await db.person.findUnique({
      where: { id: input.renterId },
      select: { firstName: true, lastName: true },
    });
    if (!renter) {
      throw new Error(errorMSG.renterNotFound);
    }
  }

  const newShop = await db.$transaction(async (prisma) => {
    const shop = await prisma.shop.create({
      data: {
        plaque: input.plaque,
        area: input.area,
        floor: input.floor,
        type: input.type as ShopType,
        ownerId: input.ownerId,
        renterId: input.renterId || null,
        ownerName: fullName(owner),
        renterName: renter ? fullName(renter) : null,
        bankCardMonthly: input.bankCardMonthly,
        bankCardYearly: input.bankCardYearly,
      },
    });

    await createStartingHistory(prisma, shop, "ActiveByOwner");

    return shop;
  });

  return {
    shopId: newShop.id,
    plaque: newShop.plaque,
    message: successMSG.shopAdded,
  };
}

/** A unit's details: plaque, size, type, cards and rent/charge amounts. */
export async function updateShopInfo(
  data: UpdateShopInfoData
): Promise<{ plaque: number; message: string }> {
  const input = parseOrThrow(updateShopInfoSchema, data);

  const updatedShop = await db.shop.update({
    where: { id: input.id },
    data: {
      plaque: input.plaque,
      area: input.area,
      floor: input.floor,
      bankCardMonthly: input.bankCardMonthly,
      bankCardYearly: input.bankCardYearly,
      type: input.type as ShopType,
      RentAmount: input.rentAmount,
      ChargeAmount: input.chargeAmount,
      rentDate: input.rentDate,
    },
  });

  return {
    message: successMSG.shopUpdated,
    plaque: updatedShop.plaque,
  };
}
