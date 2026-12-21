"use server";

import { listElectionNews } from "@/server/elections/ownerPortal";
import { handleServerAction } from "@/utils/handleServerAction";

/** The owner portal's news: one item per published election. Any signed-in
 *  person; read only. */
export default async function getElectionNews() {
  return handleServerAction(() => listElectionNews());
}
