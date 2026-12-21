"use server";

import { listUnregistered, UnregisteredOptions } from "@/server/bank/lists";
import { adminReadAction } from "@/utils/handleServerAction";

export async function getBankIncomeTransfer(options: UnregisteredOptions = {}) {
  return adminReadAction(() => listUnregistered("incomeTransfer", options));
}
