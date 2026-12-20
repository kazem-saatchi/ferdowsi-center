"use server";

import { AddProprietorChargeData } from "@/schema/importSchema";
import { importProprietorCharges } from "@/server/imports/proprietorCharges";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addProprietorChargeFromFile(
  data: AddProprietorChargeData[]
) {
  return adminWriteAction(() => importProprietorCharges(data));
}
