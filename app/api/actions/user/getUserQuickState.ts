"use server";

import { getQuickState } from "@/server/persons/self";
import { handleServerAction } from "@/utils/handleServerAction";

/** Open to the person themself and to admins; the check is in getQuickState. */
export default async function findUserQuickState(userId: string) {
  return handleServerAction((user) => getQuickState(userId, user));
}
