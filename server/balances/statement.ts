import { db } from "@/lib/db";

/** Newest bank statement row in the database. Reports print it so the reader
 *  knows payments made after that date are not reflected yet. */
export async function lastBankTransactionDate(): Promise<Date | undefined> {
  const lastBankTransaction = await db.bankTransaction.aggregate({
    _max: { date: true },
  });
  return lastBankTransaction._max.date ?? undefined;
}
