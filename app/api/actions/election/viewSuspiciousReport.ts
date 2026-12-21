"use server";

import { viewSuspiciousReport as view } from "@/server/elections/audit";
import { adminWriteAction } from "@/utils/handleServerAction";

/** The suspicious-activity report. Each view is written to the log
 *  (REPORT_VIEWED), so this goes through the writing wrapper. */
export default async function viewSuspiciousReport(electionId: string) {
  return adminWriteAction((user) => view(electionId, user));
}
