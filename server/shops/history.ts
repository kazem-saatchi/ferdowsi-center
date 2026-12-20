// The ShopHistory rows a unit change writes. Shared by the occupancy changes in
// ./occupancy.ts, adding a unit, and the setup imports.

import { HistoryType, Prisma, Shop } from "@prisma/client";

/** Every unit added by hand or by the setup imports has history from here. */
export const HISTORY_START = "2024-01-01T00:00:00.000Z";

/** Ownership by the owner, and occupancy by the renter — or, with none, the
 *  `vacant` state — both from HISTORY_START. */
export function createStartingHistory(
  tx: Prisma.TransactionClient,
  shop: Shop,
  vacant: "ActiveByOwner" | "InActive"
) {
  const entries: Prisma.ShopHistoryCreateManyInput[] = [
    {
      shopId: shop.id,
      plaque: shop.plaque,
      personId: shop.ownerId,
      personName: shop.ownerName,
      type: "Ownership",
      startDate: HISTORY_START,
      shopType: shop.type,
    },
    {
      shopId: shop.id,
      plaque: shop.plaque,
      personId: shop.renterId || shop.ownerId,
      personName: shop.renterName || shop.ownerName,
      type: shop.renterId ? "ActiveByRenter" : vacant,
      startDate: HISTORY_START,
      shopType: shop.type,
    },
  ];
  return tx.shopHistory.createMany({ data: entries });
}

/** Ends an open period at `date`. `deactivate` also clears its isActive flag,
 *  which the history table shows as the period's badge. */
export function closeHistory(
  tx: Prisma.TransactionClient,
  id: string,
  date: Date,
  { deactivate }: { deactivate: boolean }
) {
  return tx.shopHistory.update({
    where: { id },
    data: {
      endDate: date.toISOString(),
      ...(deactivate ? { isActive: false } : {}),
    },
  });
}

/** Opens a period of `type` for `person` at `date`. */
export function openHistory(
  tx: Prisma.TransactionClient,
  shop: Pick<Shop, "id" | "plaque" | "type">,
  person: { id: string; name: string },
  type: HistoryType,
  date: Date,
  extra: { isActive?: boolean } = {}
) {
  return tx.shopHistory.create({
    data: {
      shopId: shop.id,
      plaque: shop.plaque,
      personId: person.id,
      personName: person.name,
      type,
      startDate: date.toISOString(),
      ...extra,
      shopType: shop.type,
    },
  });
}
