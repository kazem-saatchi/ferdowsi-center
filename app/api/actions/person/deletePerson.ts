"use server";

import { deletePerson } from "@/server/persons/edit";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function deletePersonById(id: string) {
  return adminWriteAction((user) => deletePerson(id, user));
}
