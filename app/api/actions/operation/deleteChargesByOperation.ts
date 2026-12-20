"use server";

import { db } from "@/lib/db";

import { adminWriteAction } from "@/utils/handleServerAction";
import { Person } from "@prisma/client";

interface DeleteOperationResponse {
  success: boolean;
  message: string;
}

async function deleteOperationsInternal(
  operationId: string,
  person: Person
): Promise<DeleteOperationResponse> {
  // No try/catch inside the transaction: catching there made Prisma commit
  // the charge deletes even when marking the operation failed, and still
  // report success. A throw here rolls both back and reaches the caller.
  await db.$transaction(async (database) => {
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
      // `referenceId` guards against clobbering a link that was since
      // re-pointed at another record.
      await database.bankTransaction.updateMany({
        where: { id: charge.bankTransactionId!, referenceId: charge.id },
        data: { registered: false, referenceId: null, referenceType: null },
      });
    }

    await database.operation.update({
      where: { id: operationId },
      data: { deleted: true },
    });
  });

  return { success: true, message: "شارژهای ثبت شده با موفقیت حذف شدند" };
}

export default async function deleteChargesByOperation(operationId: string) {
  return adminWriteAction<DeleteOperationResponse>(async (person) =>
    deleteOperationsInternal(operationId, person)
  );
}
