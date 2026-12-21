"use server";

import { RemoveInspectorData } from "@/schema/electionSchema";
import { removeInspector as remove } from "@/server/elections/inspectors";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function removeInspector(data: RemoveInspectorData) {
  return adminWriteAction((user) => remove(data, user));
}
