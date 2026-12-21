"use server";

import { deleteCandidate as remove } from "@/server/elections/candidates";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function deleteCandidate(candidateId: string) {
  return adminWriteAction((user) => remove({ id: candidateId }, user));
}
