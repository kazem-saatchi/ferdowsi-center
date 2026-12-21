"use server";

import { ReviewEvidenceData } from "@/schema/electionSchema";
import { reviewEvidence as review } from "@/server/elections/voterRecord";
import { inspectorAction } from "@/utils/handleServerAction";

/** The inspector's result after comparing the evidence (EVIDENCE_REVIEWED):
 *  the result and a note, never the values. */
export default async function reviewEvidence(data: ReviewEvidenceData) {
  return inspectorAction(data?.electionId, (user, inspector) => review(data, inspector, user));
}
