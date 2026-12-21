// Signed upload links for receipt and bill pictures: the browser puts the file
// straight into object storage. Called by the action in app/api/actions/bucket,
// which adds the session and role check.

import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "crypto";
import { errorMSG } from "@/utils/messages";
import { isUploadFolder } from "@/utils/uploadFolders";

const accessKeyId = process.env.LIARA_ACCESS_KEY!;
const secretAccessKey = process.env.LIARA_SECRET_KEY!;
const bucket = process.env.LIARA_BUCKET_NAME!;
const endpoint = process.env.LIARA_ENDPOINT!;

// Mirrors the accepted types the picker enforces in
// components/upload-file/UploadImage.tsx — the client check is a convenience,
// this one is the real gate. Each maps to the extension the file is saved with.
const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
};

const UPLOAD_LINK_FAILED = "آدرس بارگذاری ساخته نشد. دوباره تلاش کنید.";

export interface GenerateUploadUrlResponse {
  success: boolean;
  uploadUrl?: string;
  publicUrl?: string;
  message: string;
}

/**
 * A signed link to put one picture into one of the upload folders.
 *
 * The server names the file: a random id and the type's extension. It used to
 * be named after the form's title, so an empty title refused the upload and a
 * "#" or "?" in it saved a link that pointed elsewhere.
 */
export async function createUploadUrl(
  fileType: string,
  folderName: string
): Promise<GenerateUploadUrlResponse> {
  const extension = Object.prototype.hasOwnProperty.call(EXTENSIONS, fileType)
    ? EXTENSIONS[fileType]
    : undefined;
  if (!extension || !isUploadFolder(folderName)) {
    return { success: false, message: errorMSG.invalidInput };
  }

  const key = `${folderName}/${randomUUID()}.${extension}`;

  try {
    const s3 = new S3Client({
      credentials: { accessKeyId, secretAccessKey },
      endpoint,
      forcePathStyle: true,
      // The region aws-sdk v2 signed with when none was set; the storage's
      // own S3 endpoint ignores it.
      region: "us-east-1",
      // Otherwise the signed link carries a checksum of an empty body, which
      // the real file then fails. Checksums only where an operation needs one.
      requestChecksumCalculation: "WHEN_REQUIRED",
    });

    // A pre-signed URL for the client to put the file with, valid an hour.
    const uploadUrl = await getSignedUrl(
      s3,
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        ContentType: fileType,
        ACL: "public-read", // Make object public
      }),
      { expiresIn: 3600 }
    );

    return {
      success: true,
      uploadUrl,
      publicUrl: `${endpoint}/${bucket}/${key}`,
      message: "آدرس بارگذاری ساخته شد.",
    };
  } catch (error) {
    // The storage service's own English error is for the log, not the admin.
    console.error("Failed to sign an upload link:", error);
    return { success: false, message: UPLOAD_LINK_FAILED };
  }
}
