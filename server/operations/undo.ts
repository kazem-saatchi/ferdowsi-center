import { db } from "@/lib/db";
import { errorMSG } from "@/utils/messages";
import { releaseBankTransaction } from "@/server/bank/release";

export interface DeleteOperationResponse {
  success: boolean;
  message: string;
}

/**
 * Undo one operation: delete every charge it made and mark it deleted.
 */
export async function undoOperation(
  operationId: string
): Promise<DeleteOperationResponse> {
  // No try/catch inside the transaction: catching there made Prisma commit
  // the charge deletes even when marking the operation failed, and still
  // report success. A throw here rolls both back and reaches the caller.
  await db.$transaction(async (database) => {
    // Mark it first, and only while it is live: a second undo (another tab,
    // a double click) waits on this row, then finds it already marked and is
    // refused, instead of reporting success for an undo it did not make.
    const marked = await database.operation.updateMany({
      where: { id: operationId, deleted: false },
      data: { deleted: true },
    });
    if (marked.count === 0) {
      const exists = await database.operation.findUnique({
        where: { id: operationId },
        select: { id: true },
      });
      throw new Error(
        exists ? errorMSG.operationAlreadyUndone : errorMSG.operationNotFound
      );
    }

    // A bounced transfer is registered as a charge in its own operation, and
    // deleting that operation is the only way to undo it. Release the bank
    // rows those charges consumed, the same way deleting a payment does:
    // otherwise the row stays `registered = true`, points at a deleted charge,
    // drops out of the card-transfer list and can never be registered again.
    const chargeBacks = await database.charge.findMany({
      where: { operationId, bankTransactionId: { not: null } },
      select: { id: true, bankTransactionId: true },
    });

    await database.charge.deleteMany({ where: { operationId } });

    for (const charge of chargeBacks) {
      await releaseBankTransaction(
        database,
        charge.bankTransactionId!,
        charge.id
      );
    }
  });

  return { success: true, message: "شارژهای ثبت شده با موفقیت حذف شدند" };
}
