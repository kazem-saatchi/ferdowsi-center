"use server";

import { registerBouncedTransfer } from "@/server/payments/register";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addFailedPayment(id: string) {
  return adminWriteAction(() => registerBouncedTransfer(id));
}
