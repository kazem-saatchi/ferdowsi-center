"use server";

import { listLinkVoters } from "@/server/elections/queries";
import { electionAdminReadAction } from "@/utils/handleServerAction";

export default async function getLinkVoters(electionId: string) {
  return electionAdminReadAction(() => listLinkVoters(electionId), electionId);
}
