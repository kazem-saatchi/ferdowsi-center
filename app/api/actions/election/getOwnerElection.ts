"use server";

import { getOwnerElection as read } from "@/server/elections/ownerPortal";
import { handleServerAction } from "@/utils/handleServerAction";

/** One election in the owner portal (ELEC-10): the candidates before it
 *  closes, the results once published. Any signed-in person; read only. */
export default async function getOwnerElection(electionId: string) {
  return handleServerAction((user) => read(electionId, user.role));
}
