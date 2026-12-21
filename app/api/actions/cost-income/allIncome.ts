"use server";

import { findAllIncomes } from "@/server/costs/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function allIncomes() {
  return adminReadAction(() => findAllIncomes());
}
