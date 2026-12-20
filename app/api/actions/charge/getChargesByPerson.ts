"use server";

import { GetChargeByPersonData } from "@/schema/chargeSchema";
import { findChargesByPerson as findByPerson } from "@/server/charges/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findChargesByPerson(data: GetChargeByPersonData) {
  return adminReadAction(() => findByPerson(data));
}
