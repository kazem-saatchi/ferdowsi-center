"use server";

import {
  UpdatePaymentProprietorProps,
  movePaymentBucket,
} from "@/server/payments/edit";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function updatePaymentProprietorAction(
  data: UpdatePaymentProprietorProps
) {
  return adminWriteAction(() => movePaymentBucket(data));
}
