"use server";

import { listInspectorVoters } from "@/server/elections/voterRecord";
import { inspectorAction } from "@/utils/handleServerAction";

/** The inspector's voter list after opening: referrals first, then every
 *  voter with the status of their link and vote (never a choice). */
export default async function getInspectorVoters(electionId: string) {
  return inspectorAction(electionId, () => listInspectorVoters(electionId));
}
