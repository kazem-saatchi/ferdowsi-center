"use server";

import { getInspectorElection as read } from "@/server/elections/queries";
import { inspectorAction } from "@/utils/handleServerAction";

export default async function getInspectorElection(electionId: string) {
  return inspectorAction(electionId, (_user, inspector) => read(electionId, inspector.id));
}
