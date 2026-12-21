// Signed upload links for receipt and bill pictures: the browser puts the file
// straight into object storage. Called by the action in app/api/actions/bucket,
// which adds the session and role check.

import { S3Client } from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import { randomUUID } from "crypto";
import { errorMSG } from "@/utils/messages";
import { MAX_UPLOAD_BYTES, isUploadFolder } from "@/utils/uploadFolders";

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
  /** Where to POST the picture, and the signed form fields to send with it,
   *  before the file itself. */
  upload?: { url: string; fields: Record<string, string> };
  publicUrl?: string;
  message: string;
}

/**
 * A signed form to upload one picture into one of the upload folders.
 *
 * A signed form rather than a signed PUT link: its policy carries a size
 * range, so the storage service itself refuses a file over 2 MB. A PUT link
 * cannot limit size, and took a file of any size for its whole hour.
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

    // Valid an hour, for this key, this type and at most MAX_UPLOAD_BYTES.
    const upload = await createPresignedPost(s3, {
      Bucket: bucket,
      Key: key,
      Conditions: [
        ["content-length-range", 1, MAX_UPLOAD_BYTES],
        ["eq", "$Content-Type", fileType],
        { acl: "public-read" },
      ],
      Fields: { acl: "public-read", "Content-Type": fileType }, // Make object public
      Expires: 3600,
    });

    return {
      success: true,
      upload,
      publicUrl: `${endpoint}/${bucket}/${key}`,
      message: "آدرس بارگذاری ساخته شد.",
    };
  } catch (error) {
    // The storage service's own English error is for the log, not the admin.
    console.error("Failed to sign an upload link:", error);
    return { success: false, message: UPLOAD_LINK_FAILED };
  }
}
