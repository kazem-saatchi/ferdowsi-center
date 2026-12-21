"use server";

import { WithdrawCandidateData } from "@/schema/electionSchema";
import { withdrawCandidate as withdraw } from "@/server/elections/candidates";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function withdrawCandidate(data: WithdrawCandidateData) {
  return adminWriteAction((user) => withdraw(data, user));
}
