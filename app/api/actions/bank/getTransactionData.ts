"use server";

import { findBankTransaction } from "@/server/bank/lists";
import { adminReadAction } from "@/utils/handleServerAction";

export async function getTransactionData(bankTransactionId: string) {
  return adminReadAction(() => findBankTransaction(bankTransactionId));
}
