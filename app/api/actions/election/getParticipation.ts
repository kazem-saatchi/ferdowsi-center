"use server";

import { listParticipation } from "@/server/elections/results";
import { electionAdminReadAction } from "@/utils/handleServerAction";

/** Who voted, how and when, for the participation Excel; never what. */
export default async function getParticipation(electionId: string) {
  return electionAdminReadAction(() => listParticipation(electionId), electionId);
}
