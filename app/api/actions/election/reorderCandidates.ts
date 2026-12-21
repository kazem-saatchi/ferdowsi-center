"use server";

import { ReorderData } from "@/schema/electionSchema";
import { reorderCandidates as reorder } from "@/server/elections/candidates";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function reorderCandidates(data: ReorderData) {
  return adminWriteAction(() => reorder(data));
}
