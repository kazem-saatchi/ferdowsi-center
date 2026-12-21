// Cost and income reads for the admin panel. Called by the actions in
// app/api/actions/cost-income, which add the session and role check.

import { db } from "@/lib/db";
import { successMSG } from "@/utils/messages";
import { Cost, Income } from "@prisma/client";

export async function findAllCosts(): Promise<{
  costsList: Cost[];
  message: string;
}> {
  const costsList = await db.cost.findMany({
    where: {},
    orderBy: { date: "desc" },
  });

  return { costsList, message: successMSG.costAdded };
}

export async function findAllIncomes(): Promise<{
  incomesList: Income[];
  message: string;
}> {
  const incomesList = await db.income.findMany({ orderBy: { date: "desc" } });
  return { incomesList, message: successMSG.incomeAdded };
}
