/** The folders receipt and bill pictures go into, one per form. The upload
 *  link is refused for any other folder. */
export const UPLOAD_FOLDERS = ["payment-image", "cost-image", "income-image"] as const;

export type UploadFolder = (typeof UPLOAD_FOLDERS)[number];

export const isUploadFolder = (value: string): value is UploadFolder =>
  (UPLOAD_FOLDERS as readonly string[]).includes(value);

/** Largest picture accepted: 2 MB. The picker checks it first; the signed
 *  upload policy makes the storage service refuse anything larger. */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
