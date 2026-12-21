"use server";

import { ReissueLinkData } from "@/schema/electionSchema";
import { reissueLink as reissue } from "@/server/elections/links";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function reissueLink(data: ReissueLinkData) {
  return adminWriteAction((user) => reissue(data, user));
}
