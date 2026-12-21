"use server";

import { listMyInspections } from "@/server/elections/queries";
import { handleServerAction } from "@/utils/handleServerAction";

/** The elections the signed-in person inspects; empty for everyone else.
 *  Any role: inspectors are often plain owners. */
export default async function getMyInspections() {
  return handleServerAction((user) => listMyInspections(user.id));
}
