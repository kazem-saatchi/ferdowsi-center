"use server";

import { getPaymentBucketPreview } from "@/server/payments/queries";
import { adminWriteAction } from "@/utils/handleServerAction";

/** Read-only, but ADMIN-only like the update it previews: it discloses who
 *  held a unit on a past date. */
export default async function getPaymentBucketPreviewAction(paymentId: string) {
  return adminWriteAction(() => getPaymentBucketPreview(paymentId));
}
