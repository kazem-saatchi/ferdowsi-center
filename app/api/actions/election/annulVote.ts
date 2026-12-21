"use server";

import { AnnulVoteData } from "@/schema/electionSchema";
import { annulVote as annul } from "@/server/elections/annul";
import { inspectorAction } from "@/utils/handleServerAction";

/** ابطال رأی (ELEC-14): only an inspector of the election. The browser sends
 *  the ballot id and nonce it opened with the inspector's key; the server
 *  checks them against ballotCheck. Returns success or failure only. */
export default async function annulVote(data: AnnulVoteData) {
  return inspectorAction(data?.electionId, (user, inspector) => annul(data, inspector, user));
}
