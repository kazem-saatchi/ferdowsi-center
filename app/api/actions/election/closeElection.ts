"use server";

import { ElectionIdData } from "@/schema/electionSchema";
import { closeElection as close } from "@/server/elections/elections";
import { adminWriteAction } from "@/utils/handleServerAction";

/** «بستن و شمارش», once the voting time is over. */
export default async function closeElection(data: ElectionIdData) {
  return adminWriteAction((user) => close(data, user));
}
