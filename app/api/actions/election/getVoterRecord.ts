"use server";

import { VoterRecordData } from "@/schema/electionSchema";
import { viewVoterRecord } from "@/server/elections/voterRecord";
import { adminWriteAction } from "@/utils/handleServerAction";

/** The voter record on the admin page (ELEC-14). ADMIN only, and through the
 *  writing wrapper: every view is written to the log (VOTER_VIEWED). No
 *  evidence values and no sealed ballot link in it. */
export default async function getVoterRecord(data: VoterRecordData) {
  return adminWriteAction((user) => viewVoterRecord(data, { kind: "ADMIN" }, user));
}
