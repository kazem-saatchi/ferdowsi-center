"use server";

import { listReceipts } from "@/server/elections/ownerPortal";
import { handleServerAction } from "@/utils/handleServerAction";

/** Every receipt code of a published election with its status, by code;
 *  nothing else (ELEC-10). Any signed-in person. */
export default async function getReceiptList(electionId: string) {
  return handleServerAction(() => listReceipts(electionId));
}
