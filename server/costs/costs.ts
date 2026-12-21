// The building's costs, entered by hand or from an outgoing bank row. Called by
// the actions in app/api/actions/cost-income, which add the session and role
// check.

import { db } from "@/lib/db";
import {
  AddCostData,
  AddCostFromBankData,
  addCostFromBankSchema,
  addCostSchema,
} from "@/schema/cost-IncomeSchema";
import { parseOrThrow } from "@/server/validation";
import { claimBankTransaction } from "@/utils/bankRegistration";
import { errorMSG, successMSG } from "@/utils/messages";
import { CostCategory } from "@prisma/client";

export interface AddCostResponse {
  costId: string;
  message: string;
}

export async function createCost(data: AddCostData): Promise<AddCostResponse> {
  const input = parseOrThrow(addCostSchema, data);

  const newCost = await db.cost.create({
    data: {
      title: input.title,
      amount: input.amount,
      date: input.date,
      description: input.description,
      category: input.category as CostCategory,
      billImage: input.billImage,
      proprietor: input.proprietor,
    },
  });

  return { costId: newCost.id, message: successMSG.costAdded };
}

export async function createCostFromBank(
  data: AddCostFromBankData
): Promise<AddCostResponse> {
  const input = parseOrThrow(addCostFromBankSchema, data);

  // Fast, friendly pre-check only. The authoritative check is the conditional
  // claim inside the transaction below — this read cannot be trusted, because
  // another request can register the row between here and the write.
  const checkCost = await db.cost.findFirst({
    where: { bankTransactionId: input.bankTransactionId },
  });

  if (checkCost) {
    throw new Error(errorMSG.txAlreadyExist);
  }

  const newCost = await db.$transaction(async (prisma) => {
    const newCost = await prisma.cost.create({
      data: {
        title: input.title,
        amount: input.amount,
        date: input.date,
        description: input.description,
        category: input.category as CostCategory,
        billImage: input.billImage,
        proprietor: input.proprietor,
        bankTransactionId: input.bankTransactionId,
      },
    });

    // Claim after creating, inside the same transaction: a losing claim throws
    // and rolls the cost back, so one bank row can never become two costs — or
    // a cost on top of a payment.
    await claimBankTransaction(prisma, {
      bankTransactionId: input.bankTransactionId,
      referenceId: newCost.id,
      referenceType: "COST",
      category: input.proprietor ? "YEARLY" : "MONTHLY",
    });

    return newCost;
  });

  return { costId: newCost.id, message: successMSG.costAdded };
}
