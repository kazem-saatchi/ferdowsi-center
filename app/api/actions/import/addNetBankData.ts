"use server";

import type { NetBankTransactionData } from "@/components/upload-file/readFile";
import { importNetBankStatement } from "@/server/imports/bank";
import { adminWriteAction } from "@/utils/handleServerAction";
import { AccountType } from "@prisma/client";

export default async function addNetBankDataFromFile(
  accountType: AccountType,
  bankAccountNumber: string,
  data: NetBankTransactionData[]
) {
  return adminWriteAction(() =>
    importNetBankStatement(accountType, bankAccountNumber, data)
  );
}
