"use server";

import { AddCostData } from "@/schema/cost-IncomeSchema";
import { createCost } from "@/server/costs/costs";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addCost(data: AddCostData) {
  return adminWriteAction(() => createCost(data));
}
