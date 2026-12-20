"use server";

import type { BankTransactionData } from "@/components/upload-file/readFile";
import { importBankStatement } from "@/server/imports/bank";
import { adminWriteAction } from "@/utils/handleServerAction";
import { AccountType } from "@prisma/client";

export default async function addBankDataFromFile(
  accountType: AccountType,
  bankAccountNumber: string,
  data: BankTransactionData[]
) {
  return adminWriteAction(() =>
    importBankStatement(accountType, bankAccountNumber, data)
  );
}
