"use server";

import { listElections } from "@/server/elections/queries";
import { electionAdminReadAction } from "@/utils/handleServerAction";

export default async function getElections() {
  return electionAdminReadAction(() => listElections());
}
