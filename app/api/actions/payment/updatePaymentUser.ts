"use server";

import { UpdatePaymentUserProps, reassignPayment } from "@/server/payments/edit";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function updatePaymentUserAction(
  data: UpdatePaymentUserProps
) {
  return adminWriteAction(() => reassignPayment(data));
}
