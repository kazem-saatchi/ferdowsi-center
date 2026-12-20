// Not a "use server" module: applyHistoryDateChange takes a Prisma
// transaction client, so it must only ever be called from other server code.
// Exported from updateHistory.ts it was also a browser-callable endpoint.

import { errorMSG } from "@/utils/messages";
import { Prisma, HistoryType } from "@prisma/client";

/** The two dates a moved occupancy boundary lies between, in either order. */
export interface OccupancyChange {
  from: Date;
  to: Date;
}

export interface UpdateHistoryData {
  id: string;
  shopId: string;
  personId: string;
  date: Date;
  type: "startDate" | "endDate";
}

/**
 * Applies a start/end date change to a ShopHistory row (and its adjacent
 * "twin" row that shares the boundary) inside the given transaction.
 *
 * Throws on any validation failure so the surrounding transaction rolls back.
 * Returns the shopId whose charges may need recalculation, and — for an
 * occupancy edit — the days whose occupant changed: between the boundary's old
 * and new date. An Ownership edit moves no occupancy, so it returns null.
 */
export async function applyHistoryDateChange(
  tx: Prisma.TransactionClient,
  data: UpdateHistoryData
): Promise<{ shopId: string; occupancyChange: OccupancyChange | null }> {
  const { id, shopId, personId, date, type } = data;

  const newDate = new Date(date);

  const history = await tx.shopHistory.findUnique({ where: { id } });

  if (!history) {
    throw new Error(errorMSG.historyNotFound);
  }

  if (shopId !== history.shopId || personId !== history.personId) {
    throw new Error(errorMSG.shopIdMismatch);
  }

  if (type === "startDate") {
    if (history.endDate && newDate > history.endDate) {
      throw new Error(errorMSG.invalidStartDate);
    }
  }

  if (type === "endDate") {
    if (newDate < history.startDate) {
      throw new Error(errorMSG.invalidEndDate);
    }
    // A still-open (null) end date cannot be edited.
    if (history.endDate === null) {
      throw new Error(errorMSG.invalidEndDate);
    }
  }

  // Keep the adjacent period that shares this boundary in sync.
  //
  // The twin is the row sitting on the OTHER side of the boundary we are
  // moving, so it must be located by this row's CURRENT edge (not the new
  // target date). It must also belong to the same history family — an
  // occupancy edit (Active*/InActive) only pairs with an occupancy row, and
  // an ownership edit only pairs with another Ownership row — so we never
  // accidentally drag an Ownership boundary while editing occupancy, or vice
  // versa, when both happen to share a date.
  const twinTypeFilter: Prisma.EnumHistoryTypeFilter =
    history.type === HistoryType.Ownership
      ? { equals: HistoryType.Ownership }
      : {
          in: [
            HistoryType.ActiveByOwner,
            HistoryType.ActiveByRenter,
            HistoryType.InActive,
          ],
        };

  const twinSearchParams: Prisma.ShopHistoryWhereInput =
    type === "startDate"
      ? // moving this row's start → twin is the row that currently ENDS here
        {
          shopId,
          id: { not: id },
          type: twinTypeFilter,
          endDate: history.startDate,
        }
      : // moving this row's end → twin is the row that currently STARTS here
        {
          shopId,
          id: { not: id },
          type: twinTypeFilter,
          startDate: history.endDate as Date,
        };

  const twinHistory = await tx.shopHistory.findFirst({
    where: twinSearchParams,
  });

  if (twinHistory) {
    if (type === "startDate") {
      // twin.endDate will become newDate → its period must not go negative.
      if (newDate < twinHistory.startDate) {
        throw new Error(errorMSG.invalidStartDate);
      }
    }

    if (type === "endDate") {
      // twin.startDate will become newDate → must not pass twin's own end.
      if (twinHistory.endDate && newDate > twinHistory.endDate) {
        throw new Error(errorMSG.invalidEndDate);
      }
    }

    await tx.shopHistory.update({
      where: { id: twinHistory.id },
      data: {
        endDate: type === "startDate" ? newDate : twinHistory.endDate,
        startDate: type === "endDate" ? newDate : twinHistory.startDate,
      },
    });
  }

  await tx.shopHistory.update({
    where: { id },
    data: {
      startDate: type === "startDate" ? newDate : history.startDate,
      endDate: type === "endDate" ? newDate : history.endDate,
    },
  });

  const oldEdge =
    type === "startDate" ? history.startDate : (history.endDate as Date);

  return {
    shopId: history.shopId,
    occupancyChange:
      history.type === HistoryType.Ownership
        ? null
        : { from: oldEdge, to: newDate },
  };
}
