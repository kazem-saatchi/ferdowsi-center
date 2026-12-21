"use server";

import { SearchData, searchSchema } from "@/schema/electionSchema";
import { searchOwners as search } from "@/server/elections/queries";
import { parseOrThrow } from "@/server/validation";
import { electionAdminReadAction } from "@/utils/handleServerAction";

/** Owners of active STORE and OFFICE units, by name, plaque or national ID. */
export default async function searchOwners(data: SearchData) {
  return electionAdminReadAction(() => search(parseOrThrow(searchSchema, data).query));
}
