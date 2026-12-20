"use server";

import { UpdatePersonRoleData } from "@/schema/personSchema";
import { updatePersonRole as updateRole } from "@/server/persons/edit";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function updatePersonRole(data: UpdatePersonRoleData) {
  return adminWriteAction(() => updateRole(data));
}
