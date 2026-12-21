"use server";

import { ReceiptLookupData } from "@/schema/electionSchema";
import { lookupReceipt as lookup } from "@/server/elections/ownerPortal";
import { handleServerAction } from "@/utils/handleServerAction";

/** The receipt check (ELEC-10): «شمارش شد», «باطل شده» or «این کد یافت
 *  نشد», after publishing only. Never the choices. Any signed-in person. */
export default async function lookupReceipt(data: ReceiptLookupData) {
  return handleServerAction(() => lookup(data));
}
