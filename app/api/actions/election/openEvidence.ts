"use server";

import { VoterRecordData } from "@/schema/electionSchema";
import { openEvidence as open } from "@/server/elections/voterRecord";
import { inspectorAction } from "@/utils/handleServerAction";

/** The inspector's own sealed copies of a voter's identity evidence, to open
 *  in their browser with their key file. Logged (EVIDENCE_OPENED). Admins are
 *  refused: they are not inspectors. */
export default async function openEvidence(data: VoterRecordData) {
  return inspectorAction(data?.electionId, (user, inspector) => open(data, inspector, user));
}
