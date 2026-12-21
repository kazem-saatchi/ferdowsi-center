"use server";

import { listUnregistered, UnregisteredOptions } from "@/server/bank/lists";
import { adminReadAction } from "@/utils/handleServerAction";

export async function getBankFailedCardTransfer(options: UnregisteredOptions = {}) {
  return adminReadAction(() => listUnregistered("failedCardTransfer", options));
}
