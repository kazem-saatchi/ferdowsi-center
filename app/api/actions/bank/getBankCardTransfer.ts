"use server";

import { listUnregistered, UnregisteredOptions } from "@/server/bank/lists";
import { adminReadAction } from "@/utils/handleServerAction";

export async function getBankCardTransfer(options: UnregisteredOptions = {}) {
  return adminReadAction(() => listUnregistered("cardTransfer", options));
}
