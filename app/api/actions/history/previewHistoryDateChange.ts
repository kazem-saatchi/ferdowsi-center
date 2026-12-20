"use server";

import { db } from "@/lib/db";
import { adminWriteAction } from "@/utils/handleServerAction";
import { successMSG } from "@/utils/messages";
import { Person } from "@prisma/client";
import {
  recomputeShopCharges,
  OperationChargeDiff,
  ShopChargeRecalc,
  UnbilledRentWindow,
} from "@/server/charges/recalc";
import {
  applyHistoryDateChange,
  UpdateHistoryData,
} from "@/app/api/actions/history/applyHistoryDateChange";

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
 * Computes what would happen to a shop's monthly charges and rent if a history date
 * were changed — WITHOUT persisting anything. It runs the exact same
 * apply + recompute code path as the real commit inside a transaction, then
 * throws a sentinel to roll it back. This guarantees the preview can never
 * diverge from what the commit actually does.
 */
async function previewHistoryDateChange(
  data: UpdateHistoryData,
  user: Person
): Promise<PreviewHistoryDateChangeResponse> {
  let recalc: ShopChargeRecalc = { diffs: [], unbilledRent: [] };

  try {
    await db.$transaction(async (tx) => {
      const { shopId, occupancyChange } = await applyHistoryDateChange(
        tx,
        data
      );
      throw new PreviewRollback(
        await recomputeShopCharges(tx, shopId, {
          apply: false,
          changedDays: occupancyChange,
        })
      );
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

export default async function previewHistoryDateChangeAction(
  data: UpdateHistoryData
) {
  return adminWriteAction<PreviewHistoryDateChangeResponse>((user) =>
    previewHistoryDateChange(data, user)
  );
}
