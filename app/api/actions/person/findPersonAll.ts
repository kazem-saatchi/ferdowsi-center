"use server";

import { findAllPersons } from "@/server/persons/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findPersonAll() {
  return adminReadAction(() => findAllPersons());
}
