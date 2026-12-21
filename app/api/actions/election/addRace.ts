"use server";

import { AddRaceData } from "@/schema/electionSchema";
import { addRace as add } from "@/server/elections/elections";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addRace(data: AddRaceData) {
  return adminWriteAction((user) => add(data, user));
}
