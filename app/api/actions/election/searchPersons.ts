"use server";

import { SearchData, searchSchema } from "@/schema/electionSchema";
import { searchPersons as search } from "@/server/persons/queries";
import { parseOrThrow } from "@/server/validation";
import { electionAdminReadAction } from "@/utils/handleServerAction";

/** People by name, national ID or phone, for adding an inspector or a
 *  representative. */
export default async function searchPersons(data: SearchData) {
  return electionAdminReadAction(() => search(parseOrThrow(searchSchema, data).query));
}
