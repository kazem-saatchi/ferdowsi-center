"use server";

import { AddPersonData } from "@/schema/personSchema";
import { createPerson } from "@/server/persons/edit";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addPerson(data: AddPersonData) {
  return adminWriteAction(() => createPerson(data));
}
