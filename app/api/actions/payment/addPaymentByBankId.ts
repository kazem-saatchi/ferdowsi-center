"use server";

import { addPaymentByBankIdData } from "@/schema/paymentSchema";
import { createPaymentFromBankRow } from "@/server/payments/register";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addPaymentByBankId(data: addPaymentByBankIdData) {
  return adminWriteAction(() => createPaymentFromBankRow(data));
}
