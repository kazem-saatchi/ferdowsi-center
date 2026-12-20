// Moving a start or end date of a ShopHistory row, and re-splitting the
// charges that date change affects. Called by the actions in
// app/api/actions/history, which add the session and role check.

import { db } from "@/lib/db";
import {
  OperationChargeDiff,
  recomputeShopCharges,
  ShopChargeRecalc,
  UnbilledRentWindow,
} from "@/server/charges/recalc";
import { toBillingDay } from "@/server/charges/proration";
import { errorMSG, successMSG } from "@/utils/messages";
import { Prisma, HistoryType } from "@prisma/client";

/** The two dates a moved occupancy boundary lies between, in either order. */
export interface OccupancyChange {
  from: Date;
  to: Date;
}

/** Compares two dates by the Tehran calendar day they fall on, the way billing
 *  counts them. The date picker sends whatever time of day it holds, so two
 *  instants hours apart can be the same day. */
const dayOf = (date: Date) => toBillingDay(date).getTime();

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

  // Every period must keep at least one day. A period with none is not just
  // empty: its start and end both sit on its neighbours' boundary, so the next
  // edit there can pick it as the twin instead of the real neighbour.
  if (type === "startDate") {
    if (history.endDate && dayOf(newDate) >= dayOf(history.endDate)) {
      throw new Error(errorMSG.invalidStartDate);
    }
  }

  if (type === "endDate") {
    if (dayOf(newDate) <= dayOf(history.startDate)) {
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
      // twin.endDate will become newDate → it must keep at least one day.
      if (dayOf(newDate) <= dayOf(twinHistory.startDate)) {
        throw new Error(errorMSG.invalidStartDate);
      }
    }

    if (type === "endDate") {
      // twin.startDate will become newDate → it must keep at least one day.
      if (
        twinHistory.endDate &&
        dayOf(newDate) >= dayOf(twinHistory.endDate)
      ) {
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

/** Applies the date change and re-splits the shop's charges, in `tx`. With
 *  `apply: false` the charges are only compared, not rewritten. */
async function changeDateAndRecompute(
  tx: Prisma.TransactionClient,
  data: UpdateHistoryData,
  apply: boolean
): Promise<ShopChargeRecalc> {
  const { shopId, occupancyChange } = await applyHistoryDateChange(tx, data);
  return recomputeShopCharges(tx, shopId, {
    apply,
    changedDays: occupancyChange,
  });
}

export interface PreviewHistoryDateChangeResponse {
  success: boolean;
  message: string;
  diffs: OperationChargeDiff[];
  unbilledRent: UnbilledRentWindow[];
}

// Sentinel used to roll back the preview transaction after computing the diff.
class PreviewRollback {
  constructor(public recalc: ShopChargeRecalc) {}
}

/**
 * Computes what would happen to a shop's monthly charges and rent if a history
 * date were changed — WITHOUT persisting anything. It runs the exact same
 * apply + recompute code path as the real commit inside a transaction, then
 * throws a sentinel to roll it back. This guarantees the preview can never
 * diverge from what the commit actually does.
 */
export async function previewHistoryDateChange(
  data: UpdateHistoryData
): Promise<PreviewHistoryDateChangeResponse> {
  let recalc: ShopChargeRecalc = { diffs: [], unbilledRent: [] };

  try {
    await db.$transaction(async (tx) => {
      throw new PreviewRollback(await changeDateAndRecompute(tx, data, false));
    });
  } catch (error) {
    if (error instanceof PreviewRollback) {
      recalc = error.recalc;
    } else {
      // Real validation / DB error — let handleServerAction report it.
      throw error;
    }
  }

  return {
    success: true,
    message: successMSG.actionSucceeded,
    diffs: recalc.diffs,
    unbilledRent: recalc.unbilledRent,
  };
}

export interface UpdateHistoryResponse {
  success: boolean;
  message: string;
  recalculated?: OperationChargeDiff[];
  noOccupantWindows?: boolean;
  /** Rent runs the unit now has renter days in but was never billed for. */
  unbilledRent?: UnbilledRentWindow[];
}

/** Commits the date change and the re-split charges in one transaction. */
export async function updateHistoryDate(
  data: UpdateHistoryData
): Promise<UpdateHistoryResponse> {
  const { diffs: recalculated, unbilledRent } = await db.$transaction((tx) =>
    changeDateAndRecompute(tx, data, true)
  );

  const noOccupantWindows = recalculated.some((op) => op.noOccupantInWindow);

  return {
    success: true,
    message: noOccupantWindows
      ? successMSG.historyUpdatedChargesKept
      : successMSG.historyUpdated,
    recalculated,
    noOccupantWindows,
    unbilledRent,
  };
}
