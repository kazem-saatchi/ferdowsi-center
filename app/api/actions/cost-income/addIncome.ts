"use server";

import { AddIncomeData } from "@/schema/cost-IncomeSchema";
import { createIncome } from "@/server/costs/incomes";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addIncome(data: AddIncomeData) {
  return adminWriteAction(() => createIncome(data));
}
