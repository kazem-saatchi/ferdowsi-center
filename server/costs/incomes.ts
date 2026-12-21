// The building's other income, entered by hand. Called by the actions in
// app/api/actions/cost-income, which add the session and role check.

import { db } from "@/lib/db";
import { AddIncomeData, addIncomeSchema } from "@/schema/cost-IncomeSchema";
import { parseOrThrow } from "@/server/validation";
import { successMSG } from "@/utils/messages";

export async function createIncome(
  data: AddIncomeData
): Promise<{ incomeId: string; message: string }> {
  const input = parseOrThrow(addIncomeSchema, data);

  const newIncome = await db.income.create({
    data: {
      title: input.title,
      amount: input.amount,
      date: input.date,
      description: input.description,
      billImage: input.billImage,
      proprietor: input.proprietor,
      name: input.name,
    },
  });

  return { incomeId: newIncome.id, message: successMSG.incomeAdded };
}
