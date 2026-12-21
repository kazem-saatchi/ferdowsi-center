"use server";

import { SmsExportData } from "@/schema/electionSchema";
import { exportSmsLinks as exportLinks } from "@/server/elections/links";
import { adminWriteAction } from "@/utils/handleServerAction";

/** The rows of the sms.ir file, links included. Logged. */
export default async function exportSmsLinks(data: SmsExportData) {
  return adminWriteAction((user) => exportLinks(data, user));
}
