"use server";

import { UpdateCandidateData } from "@/schema/electionSchema";
import { updateCandidate as update } from "@/server/elections/candidates";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function updateCandidate(data: UpdateCandidateData) {
  return adminWriteAction((user) => update(data, user));
}
