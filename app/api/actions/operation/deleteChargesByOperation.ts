"use server";

import { adminWriteAction } from "@/utils/handleServerAction";
import {
  undoOperation,
  type DeleteOperationResponse,
} from "@/server/operations/undo";

export default async function deleteChargesByOperation(operationId: string) {
  return adminWriteAction<DeleteOperationResponse>(async () =>
    undoOperation(operationId)
  );
}
