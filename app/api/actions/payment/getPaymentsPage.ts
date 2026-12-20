"use server";

import { findPaymentsPage } from "@/server/payments/queries";
import { adminReadAction } from "@/utils/handleServerAction";
import { PaymentListOptions } from "@/utils/ledgerListQuery";

export default async function getPaymentsPage(options: PaymentListOptions) {
  return adminReadAction(() => findPaymentsPage(options));
}
