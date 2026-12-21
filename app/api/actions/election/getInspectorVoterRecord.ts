"use server";

import { VoterRecordData } from "@/schema/electionSchema";
import { viewVoterRecord } from "@/server/elections/voterRecord";
import { inspectorAction } from "@/utils/handleServerAction";

/** The voter record on the inspector's page (ELEC-14), with their own sealed
 *  copy of the ballot link for annul and restore. Every view is logged
 *  (VOTER_VIEWED). */
export default async function getInspectorVoterRecord(data: VoterRecordData) {
  return inspectorAction(data?.electionId, (user, inspector) =>
    viewVoterRecord(data, { kind: "INSPECTOR", inspector }, user)
  );
}
