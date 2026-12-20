"use server";

import { AddPersonsShopsData } from "@/schema/importSchema";
import { importPersonsAndShops } from "@/server/imports/initialData";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addPersonsShops(data: AddPersonsShopsData[]) {
  return adminWriteAction(() => importPersonsAndShops(data));
}
