"use server";

import { getElectionResults as read } from "@/server/elections/results";
import { electionAdminReadAction } from "@/utils/handleServerAction";

/** The count of a closed election; refused while it is open. */
export default async function getElectionResults(electionId: string) {
  return electionAdminReadAction(() => read(electionId), electionId);
}
