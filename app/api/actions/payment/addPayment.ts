"use server";

import { AddPaymentByInfoData } from "@/schema/paymentSchema";
import { createPayment } from "@/server/payments/register";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addPaymentByInfo(data: AddPaymentByInfoData) {
  return adminWriteAction(() => createPayment(data));
}
