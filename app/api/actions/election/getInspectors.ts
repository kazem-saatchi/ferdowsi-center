"use server";

import { listInspectors } from "@/server/elections/queries";
import { electionAdminReadAction } from "@/utils/handleServerAction";

export default async function getInspectors(electionId: string) {
  return electionAdminReadAction(() => listInspectors(electionId), electionId);
}
