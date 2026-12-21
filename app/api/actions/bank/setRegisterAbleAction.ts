"use server";

import { removeFromUnregisteredLists } from "@/server/bank/registerAble";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function setRegisterAbleAction(id: string) {
  return adminWriteAction(() => removeFromUnregisteredLists(id));
}
