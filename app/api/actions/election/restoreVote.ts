"use server";

import { RestoreVoteData } from "@/schema/electionSchema";
import { restoreVote as restore } from "@/server/elections/annul";
import { inspectorAction } from "@/utils/handleServerAction";

/** لغو ابطال (ELEC-14): only an inspector of the election, with the same key
 *  check as the annulment. */
export default async function restoreVote(data: RestoreVoteData) {
  return inspectorAction(data?.electionId, (user, inspector) => restore(data, inspector, user));
}
