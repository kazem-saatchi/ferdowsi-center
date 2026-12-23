"use server";

import { deactivatePerson } from "@/server/persons/edit";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function deactivatePersonById(id: string) {
  return adminWriteAction((user) => deactivatePerson(id, user));
}
