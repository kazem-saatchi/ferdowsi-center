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

// Newest period first. Creation order is not period order: imports and the
// backfill scripts add rows long after the periods they describe, so sorting
// by createdAt showed a unit's history out of sequence. createdAt only breaks
// ties, e.g. an ownership and an occupancy row starting the same day.
const BY_PERIOD: Prisma.ShopHistoryOrderByWithRelationInput[] = [
  { startDate: "desc" },
  { createdAt: "desc" },
];

export const findAllHistories = () => findHistories({ orderBy: BY_PERIOD });

export const findHistoriesByPerson = (personId: string) =>
  findHistories({ where: { personId }, orderBy: BY_PERIOD });

export const findHistoriesByShop = (shopId: string) =>
  findHistories({ where: { shopId }, orderBy: BY_PERIOD });
