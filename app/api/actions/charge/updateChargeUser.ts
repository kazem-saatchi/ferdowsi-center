"use server";

import { UpdateChargeUserProps, reassignCharge } from "@/server/charges/reassign";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function updateChargeUserAction(
  data: UpdateChargeUserProps
) {
  return adminWriteAction(() => reassignCharge(data));
}
