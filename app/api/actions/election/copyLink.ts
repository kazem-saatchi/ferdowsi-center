"use server";

import { VoterIdData } from "@/schema/electionSchema";
import { revealLink } from "@/server/elections/links";
import { adminWriteAction } from "@/utils/handleServerAction";

/** The voter's message with their link, for the clipboard. Logged. */
export default async function copyLink(data: VoterIdData) {
  return adminWriteAction((user) => revealLink(data, "COPY", user));
}
