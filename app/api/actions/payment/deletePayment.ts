"use server";

import { deletePayment } from "@/server/payments/edit";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function deletePaymentById(paymentId: string) {
  return adminWriteAction(() => deletePayment(paymentId));
}
