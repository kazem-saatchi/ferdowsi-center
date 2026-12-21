"use server";

import { deleteRace as remove } from "@/server/elections/elections";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function deleteRace(raceId: string) {
  return adminWriteAction((user) => remove(raceId, user));
}
