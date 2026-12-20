"use server";

import { findPersonByIdNumber } from "@/server/persons/queries";
import { adminReadAction } from "@/utils/handleServerAction";

/** `id` is the national ID (IdNumber). */
export default async function findPersonById(id: string) {
  return adminReadAction(() => findPersonByIdNumber(id));
}
