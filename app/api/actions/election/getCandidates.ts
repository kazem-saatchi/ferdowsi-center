"use server";

import { listCandidates } from "@/server/elections/queries";
import { electionAdminReadAction } from "@/utils/handleServerAction";

export default async function getCandidates(electionId: string) {
  return electionAdminReadAction(() => listCandidates(electionId), electionId);
}
