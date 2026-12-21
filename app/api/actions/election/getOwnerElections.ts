"use server";

import { listOwnerElections } from "@/server/elections/ownerPortal";
import { handleServerAction } from "@/utils/handleServerAction";

/** The owner portal's election list (ELEC-10). Any signed-in person; read
 *  only, and never a draft. */
export default async function getOwnerElections() {
  return handleServerAction(() => listOwnerElections());
}
