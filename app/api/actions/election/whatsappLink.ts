"use server";

import { VoterIdData } from "@/schema/electionSchema";
import { revealLink } from "@/server/elections/links";
import { adminWriteAction } from "@/utils/handleServerAction";

/** The wa.me address with the voter's message filled in. Logged. */
export default async function whatsappLink(data: VoterIdData) {
  return adminWriteAction((user) => revealLink(data, "WHATSAPP", user));
}
