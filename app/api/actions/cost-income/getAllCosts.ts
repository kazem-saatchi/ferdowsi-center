"use server";

import { findAllCosts } from "@/server/costs/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function getAllCosts() {
  return adminReadAction(() => findAllCosts());
}
