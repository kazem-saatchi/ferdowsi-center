"use server";

import {
  previewHistoryDateChange,
  UpdateHistoryData,
} from "@/server/history/dateChange";
import { adminWriteAction } from "@/utils/handleServerAction";

/** Writes nothing — the preview rolls its transaction back — but it runs the
 *  same writes as the commit, so it takes the same role. */
export default async function previewHistoryDateChangeAction(
  data: UpdateHistoryData
) {
  return adminWriteAction(() => previewHistoryDateChange(data));
}
