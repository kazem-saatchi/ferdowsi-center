"use server";

import { db } from "@/lib/db";
import { adminWriteAction } from "@/utils/handleServerAction";
import { successMSG } from "@/utils/messages";
import { Person } from "@prisma/client";
import {
  recomputeShopCharges,
  OperationChargeDiff,
  UnbilledRentWindow,
} from "@/server/charges/recalc";
import {
  applyHistoryDateChange,
  UpdateHistoryData,
} from "./applyHistoryDateChange";

export type { UpdateHistoryData } from "./applyHistoryDateChange";

export interface UpdateHistoryResponse {
  success: boolean;
  message: string;
  recalculated?: OperationChargeDiff[];
  noOccupantWindows?: boolean;
  /** Rent runs the unit now has renter days in but was never billed for. */
  unbilledRent?: UnbilledRentWindow[];
}

async function updateHistory(
  data: UpdateHistoryData,
  user: Person
): Promise<UpdateHistoryResponse> {
  const { diffs: recalculated, unbilledRent } = await db.$transaction(
    async (tx) => {
      const { shopId, occupancyChange } = await applyHistoryDateChange(
        tx,
        data
      );
      return recomputeShopCharges(tx, shopId, {
        apply: true,
        changedDays: occupancyChange,
      });
    }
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

export default async function updateHistoryAction(data: UpdateHistoryData) {
  return adminWriteAction<UpdateHistoryResponse>((user) =>
    updateHistory(data, user)
  );
}
