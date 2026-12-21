"use server";

import {
  BankTransactionData,
  listBankReportRows,
} from "@/server/reports/bankReport";
import { adminReadAction } from "@/utils/handleServerAction";

export async function getBankTransactionsForReport(
  startDate: Date,
  endDate: Date
) {
  return adminReadAction<BankTransactionData[]>(() =>
    listBankReportRows(startDate, endDate)
  );
}
