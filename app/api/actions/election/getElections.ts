"use server";

import { listElections } from "@/server/elections/queries";
import { electionListReadAction } from "@/utils/handleServerAction";

/** Every election for ADMIN; only the published ones for MANAGER. */
export default async function getElections() {
  return electionListReadAction((_user, publishedOnly) => listElections({ publishedOnly }));
}
