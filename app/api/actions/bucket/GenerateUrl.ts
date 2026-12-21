"use server";

import {
  GenerateUploadUrlResponse,
  createUploadUrl,
} from "@/server/buckets/uploads";
import { verifyToken } from "@/utils/auth";
import { errorMSG } from "@/utils/messages";
import { canWrite } from "@/utils/permissions";

export default async function generateUploadUrl(
  id: string,
  fileType: string,
  folderName: string
): Promise<GenerateUploadUrlResponse> {
  const auth = await verifyToken();

  if (!auth.success || !auth.person) {
    return { success: false, message: errorMSG.unauthorized };
  }

  // Only the admin write forms (payments, costs, incomes) upload receipts.
  if (!canWrite(auth.person.role)) {
    return { success: false, message: errorMSG.noPermission };
  }

  return createUploadUrl(id, fileType, folderName);
}
