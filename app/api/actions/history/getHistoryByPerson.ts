"use server";

import { findHistoriesByPerson } from "@/server/history/queries";
import { adminReadAction } from "@/utils/handleServerAction";

export default async function findHistoryByPerson(personId: string) {
  return adminReadAction(() => findHistoriesByPerson(personId));
}
