"use server";

import {
  GetTransactionsOptions,
  listBankTransactions,
} from "@/server/bank/lists";
import { adminReadAction } from "@/utils/handleServerAction";

export async function getBankTransactions(
  options: GetTransactionsOptions = {}
) {
  return adminReadAction(() => listBankTransactions(options));
}
