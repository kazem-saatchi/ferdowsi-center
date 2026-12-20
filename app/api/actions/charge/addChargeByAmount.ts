"use server";

import { AddChargeByAmountData } from "@/schema/chargeSchema";
import { createChargeByAmount } from "@/server/charges/generate";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addChargeByAmount(data: AddChargeByAmountData) {
  return adminWriteAction(() => createChargeByAmount(data));
}
