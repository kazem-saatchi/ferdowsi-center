"use server";

import { findChargesPage } from "@/server/charges/queries";
import { adminReadAction } from "@/utils/handleServerAction";
import { LedgerListOptions } from "@/utils/ledgerListQuery";

export default async function getChargesPage(options: LedgerListOptions) {
  return adminReadAction(() => findChargesPage(options));
}
