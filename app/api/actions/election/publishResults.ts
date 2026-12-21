"use server";

import { ElectionIdData } from "@/schema/electionSchema";
import { publishResults as publish } from "@/server/elections/elections";
import { adminWriteAction } from "@/utils/handleServerAction";

/** «انتشار نتایج»: a closed election's results go to the owner portal. */
export default async function publishResults(data: ElectionIdData) {
  return adminWriteAction((user) => publish(data, user));
}
