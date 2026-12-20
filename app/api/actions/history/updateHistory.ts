"use server";

import {
  updateHistoryDate,
  UpdateHistoryData,
} from "@/server/history/dateChange";
import { adminWriteAction } from "@/utils/handleServerAction";

export default async function updateHistoryAction(data: UpdateHistoryData) {
  return adminWriteAction(() => updateHistoryDate(data));
}
