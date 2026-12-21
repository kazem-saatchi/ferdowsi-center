import { Prisma } from "@prisma/client";

/**
 * Free a bank row that a deleted payment or charge had used, so it shows up
 * again to be registered.
 *
 * The category goes too: it named the bucket of the record that is gone, and
 * the bank report counts unregistered rows as well, so a freed row kept
 * counting under that bucket with nothing registered against it.
 * `referenceId` guards against clobbering a link that was since re-pointed at
 * another record.
 */
export async function releaseBankTransaction(
  tx: Prisma.TransactionClient,
  bankTransactionId: string,
  referenceId: string
) {
  await tx.bankTransaction.updateMany({
    where: { id: bankTransactionId, referenceId },
    data: {
      registered: false,
      referenceId: null,
      referenceType: null,
      category: null,
    },
  });
}
