// Signed upload links for receipt and bill pictures: the browser puts the file
// straight into object storage. Called by the action in app/api/actions/bucket,
// which adds the session and role check.

import { S3 } from "aws-sdk";
import { errorMSG } from "@/utils/messages";

const accessKeyId = process.env.LIARA_ACCESS_KEY!;
const secretAccessKey = process.env.LIARA_SECRET_KEY!;
const bucket = process.env.LIARA_BUCKET_NAME!;
const endpoint = process.env.LIARA_ENDPOINT!;

// Mirrors the accepted types the picker enforces in
// components/upload-file/UploadImage.tsx — the client check is a convenience,
// this one is the real gate.
const ACCEPTED_FILE_TYPES = ["image/jpeg", "image/jpg", "image/png"];

// A key segment is interpolated straight into the S3 Key, so anything that
// could climb out of the intended folder is rejected rather than rewritten.
function isSafeKeySegment(value: string): boolean {
  return (
    value.length > 0 &&
    !value.includes("/") &&
    !value.includes("\\") &&
    !value.includes("..")
  );
}

export interface GenerateUploadUrlResponse {
  success: boolean;
  uploadUrl?: string;
  publicUrl?: string;
  message: string;
}

export async function createUploadUrl(
  id: string,
  fileType: string,
  folderName: string
): Promise<GenerateUploadUrlResponse> {
  if (!ACCEPTED_FILE_TYPES.includes(fileType)) {
    return { success: false, message: errorMSG.invalidInput };
  }

  if (!isSafeKeySegment(id) || !isSafeKeySegment(folderName)) {
    return { success: false, message: errorMSG.invalidInput };
  }

  const key = `${folderName}/${id}t${new Date().getTime()}`;

  try {
    const s3 = new S3({
      accessKeyId,
      secretAccessKey,
      endpoint,
      s3ForcePathStyle: true,
      signatureVersion: "v4",
    });

    // A pre-signed URL for the client to put the file with.
    const uploadUrl = await s3.getSignedUrlPromise("putObject", {
      Bucket: bucket,
      Key: key,
      ContentType: fileType,
      ACL: "public-read", // Make object public
      Expires: 3600, // 1 hour
    });

    return {
      success: true,
      uploadUrl,
      publicUrl: `${endpoint}/${bucket}/${key}`,
      message: "آدرس بارگذاری ساخته شد.",
    };
  } catch (error) {
    return {
      success: false,
      message:
        error instanceof Error ? error.message : "An unknown error occurred",
    };
  }
}
