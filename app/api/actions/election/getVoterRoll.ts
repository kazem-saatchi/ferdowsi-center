"use server";

import { getVoterRoll as read } from "@/server/elections/queries";
import { electionAdminReadAction } from "@/utils/handleServerAction";

export default async function getVoterRoll(electionId: string) {
  return electionAdminReadAction(() => read(electionId), electionId);
}
