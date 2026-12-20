"use server";

import { UpdatePersonData } from "@/schema/personSchema";
import { updatePerson } from "@/server/persons/edit";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function updatePersonInfo(data: UpdatePersonData) {
  return adminWriteAction(() => updatePerson(data));
}
