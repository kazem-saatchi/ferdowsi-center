"use server";

import { findPaymentsByPerson as findByPerson } from "@/server/payments/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findPaymentsByPerson(personId: string) {
  return adminReadAction(() => findByPerson(personId));
}
