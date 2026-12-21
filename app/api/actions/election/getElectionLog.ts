"use server";

import { ElectionLogData } from "@/schema/electionSchema";
import { listElectionLog } from "@/server/elections/queries";
import { electionAdminReadAction } from "@/utils/handleServerAction";

/** One page of the election's log, filtered. */
export default async function getElectionLog(data: ElectionLogData) {
  return electionAdminReadAction(() => listElectionLog(data), data?.electionId);
}
