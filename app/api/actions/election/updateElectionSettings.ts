"use server";

import { ElectionSettingsData } from "@/schema/electionSchema";
import { updateElectionSettings as update } from "@/server/elections/elections";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function updateElectionSettings(data: ElectionSettingsData) {
  return adminWriteAction((user) => update(data, user));
}
