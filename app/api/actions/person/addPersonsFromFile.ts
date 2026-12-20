"use server";

import { AddPersonData } from "@/schema/personSchema";
import { createPersonsFromFile } from "@/server/persons/edit";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addPersonsFromFile(data: AddPersonData[]) {
  return adminWriteAction(() => createPersonsFromFile(data));
}
