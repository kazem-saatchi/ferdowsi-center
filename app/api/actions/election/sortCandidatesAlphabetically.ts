"use server";

import { sortCandidatesAlphabetically as sort } from "@/server/elections/candidates";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function sortCandidatesAlphabetically(raceId: string) {
  return adminWriteAction(() => sort(raceId));
}
