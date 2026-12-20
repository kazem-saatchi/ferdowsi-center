// What a signed-in user sees about themselves: their units with balances, and
// the summary on their dashboard. Called by the actions in app/api/actions/user,
// which add the session check.

import { db } from "@/lib/db";
import { PersonBalanceByShopData } from "@/schema/balanceSchema";
import { SafePerson } from "@/schema/personSchema";
import {
  calculatePersonBalanceByShop,
  calculateShopBalance,
  ShopBalanceResponce,
} from "@/server/balances/shop";
import { errorMSG, successMSG } from "@/utils/messages";
import { Shop } from "@prisma/client";

export interface PersonBalancesResponse {
  shopsOwned: Shop[];
  shopsRented: Shop[];
  message: string;
  shopsBalance: ShopBalanceResponce[];
  shopsBalanceByPerson: PersonBalanceByShopData[];
}

/** The user's owned and rented units, each unit's balance, and the user's own
 *  share of each. */
export async function findMyShops(
  user: SafePerson
): Promise<PersonBalancesResponse> {
  const shopsOwned = await db.shop.findMany({ where: { ownerId: user.id } });
  const shopsRented = await db.shop.findMany({ where: { renterId: user.id } });

  const unitBalance = (shop: Shop) =>
    calculateShopBalance({ shopId: shop.id, plaque: shop.plaque });

  const shopsOwnedBalance = await Promise.all(shopsOwned.map(unitBalance));
  const shopsRentedBalance = await Promise.all(shopsRented.map(unitBalance));

  const shopsBalanceByPerson = await Promise.all(
    [...shopsOwned, ...shopsRented].map((shop) =>
      calculatePersonBalanceByShop({
        personId: user.id,
        personName: `${user.firstName} ${user.lastName}`,
        shopId: shop.id,
        plaque: shop.plaque,
      })
    )
  );

  return {
    message: successMSG.shopsFound,
    shopsOwned,
    shopsRented,
    shopsBalance: [...shopsOwnedBalance, ...shopsRentedBalance],
    shopsBalanceByPerson,
  };
}

/** How many units a person has and their overall balance. Open to the person
 *  themself and to admins. */
export async function getQuickState(
  userId: string,
  viewer: SafePerson
): Promise<{ shopsCount: number; totalBalance: number }> {
  if (viewer.id !== userId && viewer.role !== "ADMIN") {
    throw new Error(errorMSG.unauthorized);
  }

  try {
    const shopsCount = await db.shop.count({
      where: { OR: [{ ownerId: userId }, { renterId: userId }] },
    });

    const charges = await db.charge.aggregate({
      where: { personId: userId },
      _sum: { amount: true },
    });

    const payments = await db.payment.aggregate({
      where: { personId: userId },
      _sum: { amount: true },
    });

    const totalBalance =
      (payments._sum.amount ?? 0) - (charges._sum.amount ?? 0);

    return { shopsCount, totalBalance };
  } catch (error) {
    console.error("Error fetching user shop stats:", error);
    return { shopsCount: 0, totalBalance: 0 };
  }
}
