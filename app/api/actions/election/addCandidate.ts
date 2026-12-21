"use server";

import { AddCandidateData } from "@/schema/electionSchema";
import { addCandidate as add } from "@/server/elections/candidates";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addCandidate(data: AddCandidateData) {
  return adminWriteAction((user) => add(data, user));
}
