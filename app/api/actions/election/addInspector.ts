"use server";

import { AddInspectorData } from "@/schema/electionSchema";
import { addInspector as add } from "@/server/elections/inspectors";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function addInspector(data: AddInspectorData) {
  return adminWriteAction((user) => add(data, user));
}
