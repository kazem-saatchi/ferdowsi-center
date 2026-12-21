"use server";

import { CancelElectionData } from "@/schema/electionSchema";
import { cancelElection as cancel } from "@/server/elections/elections";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function cancelElection(data: CancelElectionData) {
  return adminWriteAction((user) => cancel(data, user));
}
