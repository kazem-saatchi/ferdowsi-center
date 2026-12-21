"use server";

import { ElectionIdData } from "@/schema/electionSchema";
import { openElection as open } from "@/server/elections/elections";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function openElection(data: ElectionIdData) {
  return adminWriteAction((user) => open(data, user));
}
