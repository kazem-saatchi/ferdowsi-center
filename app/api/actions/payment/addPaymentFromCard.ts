"use server";

import { registerCardTransfer } from "@/server/payments/register";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addPaymentFromCard(id: string) {
  return adminWriteAction(() => registerCardTransfer(id));
}
