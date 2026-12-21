"use server";

import { ReorderData } from "@/schema/electionSchema";
import { reorderRaces as reorder } from "@/server/elections/elections";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function reorderRaces(data: ReorderData) {
  return adminWriteAction(() => reorder(data));
}
