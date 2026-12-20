"use server";

import { AddKioskData } from "@/schema/importSchema";
import { importKiosks } from "@/server/imports/initialData";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addKioskAction(data: AddKioskData[]) {
  return adminWriteAction(() => importKiosks(data));
}
