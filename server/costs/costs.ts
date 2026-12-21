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
import { CostCategory, TransactionCategory } from "@prisma/client";

/** A CostCategory value is a TransactionCategory value: adding a cost category
 *  the bank enum lacks fails to compile here. */
const costCategoryOnBank = (category: CostCategory): TransactionCategory =>
  category;

/** Largest value Postgres INT4 (Cost.amount) can hold. */
const MAX_COST_AMOUNT = 2_147_483_647;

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

  const bankRow = await db.bankTransaction.findUnique({
    where: { id: input.bankTransactionId },
    select: { amount: true, type: true, registered: true },
  });

  if (!bankRow) throw new Error(errorMSG.bankTxNotFound);
  // Only money that left the account is a cost.
  if (bankRow.type !== "PAYMENT") throw new Error(errorMSG.costNeedsWithdrawal);
  // Fast, friendly pre-check only. The authoritative check is the conditional
  // claim inside the transaction below — this read cannot be trusted, because
  // another request can register the row between here and the write.
  if (bankRow.registered) throw new Error(errorMSG.txAlreadyExist);
  // Cost.amount is a 32-bit Int; the bank column is BigInt.
  if (bankRow.amount > BigInt(MAX_COST_AMOUNT)) {
    throw new Error(errorMSG.costAmountTooLarge);
  }

  const newCost = await db.$transaction(async (prisma) => {
    const newCost = await prisma.cost.create({
      data: {
        title: input.title,
        amount: Number(bankRow.amount),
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
      // Every cost category is also a payment category of the bank report,
      // under the same name; the type checker holds that true. MONTHLY/YEARLY
      // here put the withdrawal on the report's income side.
      category: costCategoryOnBank(input.category as CostCategory),
    });

    return newCost;
  });

  return { costId: newCost.id, message: successMSG.costAdded };
}
