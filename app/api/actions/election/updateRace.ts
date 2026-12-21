"use server";

import { UpdateRaceData } from "@/schema/electionSchema";
import { updateRace as update } from "@/server/elections/elections";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function updateRace(data: UpdateRaceData) {
  return adminWriteAction((user) => update(data, user));
}
