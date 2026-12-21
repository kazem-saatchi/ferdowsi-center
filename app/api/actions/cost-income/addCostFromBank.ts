"use server";

import { AddCostFromBankData } from "@/schema/cost-IncomeSchema";
import { createCostFromBank } from "@/server/costs/costs";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addCostFromBank(data: AddCostFromBankData) {
  return adminWriteAction(() => createCostFromBank(data));
}
