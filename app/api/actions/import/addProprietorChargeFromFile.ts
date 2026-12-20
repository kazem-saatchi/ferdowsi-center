"use server";

import { AddProprietorChargeData } from "@/schema/importSchema";
import { importProprietorCharges } from "@/server/imports/proprietorCharges";
import { adminWriteAction } from "@/utils/handleServerAction";

/** `operationId`: the one the upload's earlier chunks returned, if any. */
export default async function addProprietorChargeFromFile(
  data: AddProprietorChargeData[],
  operationId?: string
) {
  return adminWriteAction(() => importProprietorCharges(data, operationId));
}
