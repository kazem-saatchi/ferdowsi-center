"use server";

import { ReferVoterData } from "@/schema/electionSchema";
import { referVoter as refer } from "@/server/elections/voterRecord";
import { adminWriteAction } from "@/utils/handleServerAction";

/** "ارجاع به بازرس" (ELEC-14): ADMIN only. */
export default async function referVoter(data: ReferVoterData) {
  return adminWriteAction((user) => refer(data, user));
}
