// The bank report's rows for one window. Called by the action in
// app/api/actions/reports, which adds the session and role check; the grouping
// and totals are in utils/bankReportCalculations.ts.

import { db } from "@/lib/db";
import { bankAmountToNumber } from "@/utils/bankAmount";
import { TransactionCategory, TransactionType } from "@prisma/client";

export interface BankTransactionData {
  id: string;
  recieverAccount?: string | null;
  senderAccount?: string | null;
  amount: number;
  balance: number;
  type: TransactionType;
  category?: TransactionCategory | null;
  description: string;
  date: Date;
  bankAccountNumber: string;
  accountType: string;
  bankReferenceId: string;
  bankRecieptId?: string | null;
  chequeNumber?: string | null;
  branch?: number | null;
}

/** Rows dated from startDate to endDate, both inclusive, newest first. */
export async function listBankReportRows(
  startDate: Date,
  endDate: Date
): Promise<BankTransactionData[]> {
  const transactions = await db.bankTransaction.findMany({
    where: {
      date: {
        gte: startDate,
        lte: endDate,
      },
      // No registerAble filter. "Remove from list" is for deposits that are
      // not charge payments: real money in, which the report must count. A
      // duplicated import is deleted, not removed from the lists.
    },
    orderBy: { date: "desc" },
    select: {
      id: true,
      recieverAccount: true,
      senderAccount: true,
      amount: true,
      balance: true,
      type: true,
      category: true,
      description: true,
      date: true,
      bankAccountNumber: true,
      accountType: true,
      bankReferenceId: true,
      bankRecieptId: true,
      chequeNumber: true,
      branch: true,
    },
  });

  // amount/balance are BigInt in the database; this payload is declared in
  // numbers. See utils/bankAmount.ts.
  return transactions.map((t) => ({
    ...t,
    amount: bankAmountToNumber(t.amount),
    balance: bankAmountToNumber(t.balance),
  }));
}
