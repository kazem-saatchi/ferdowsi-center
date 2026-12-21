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
      // A row an admin removed from /card-transfer carries registerAble =
      // false: a duplicate import or an artifact that is not real account
      // activity. This query filtered on date alone, so those rows still
      // reached bankReportCalculations and inflated totalIncome even after
      // being hidden from every other list.
      registerAble: true,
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
