"use server";

import { viewSuspiciousReport } from "@/server/elections/audit";
import { inspectorAction } from "@/utils/handleServerAction";

/** The suspicious-activity report on the inspector's page. Each view is
 *  written to the log (REPORT_VIEWED) with the inspector's name. */
export default async function viewInspectorReport(electionId: string) {
  return inspectorAction(electionId, (user) => viewSuspiciousReport(electionId, user));
}
