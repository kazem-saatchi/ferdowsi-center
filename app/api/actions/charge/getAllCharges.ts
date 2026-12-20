"use server";

import { findAllCharges as findAll } from "@/server/charges/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findAllCharges() {
  return adminReadAction(() => findAll());
}
