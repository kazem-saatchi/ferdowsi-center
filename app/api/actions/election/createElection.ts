"use server";

import { CreateElectionData } from "@/schema/electionSchema";
import { createElection as create } from "@/server/elections/elections";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function createElection(data: CreateElectionData) {
  return adminWriteAction((user) => create(data, user));
}
