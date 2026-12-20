"use server";

import { findAllPayments as findAll } from "@/server/payments/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findAllPayments() {
  return adminReadAction(() => findAll());
}
