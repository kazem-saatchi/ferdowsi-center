// ShopHistory reads. Called by the actions in app/api/actions/history, which
// add the session and role check.

import { db } from "@/lib/db";
import { successMSG } from "@/utils/messages";
import { Prisma, ShopHistory } from "@prisma/client";

export interface FindHistoryResponse {
  success: boolean;
  message: string;
  histories?: ShopHistory[];
}

async function findHistories(
  args: Prisma.ShopHistoryFindManyArgs
): Promise<FindHistoryResponse> {
  return {
    success: true,
    message: successMSG.shopHistoryFound,
    histories: await db.shopHistory.findMany(args),
  };
}

export const findAllHistories = () =>
  findHistories({ orderBy: { createdAt: "desc" } });

export const findHistoriesByPerson = (personId: string) =>
  findHistories({
    where: { personId },
    orderBy: [{ createdAt: "desc" }, { plaque: "desc" }],
  });

export const findHistoriesByShop = (shopId: string) =>
  findHistories({ where: { shopId }, orderBy: { createdAt: "desc" } });
