"use server";

import { getElectionDetail } from "@/server/elections/queries";
import { electionAdminReadAction } from "@/utils/handleServerAction";

export default async function getElection(electionId: string) {
  return electionAdminReadAction(() => getElectionDetail(electionId), electionId);
}
