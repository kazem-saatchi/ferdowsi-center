"use server";

import { getRollWeights as previewWeights } from "@/server/elections/queries";
import { electionAdminReadAction } from "@/utils/handleServerAction";

/** The current voter roll counted both ways, for the weight switch. */
export default async function getRollWeights(electionId: string) {
  return electionAdminReadAction(() => previewWeights(electionId));
}
