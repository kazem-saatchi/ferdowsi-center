/** The folders receipt and bill pictures go into, one per form. The upload
 *  link is refused for any other folder. */
export const UPLOAD_FOLDERS = ["payment-image", "cost-image", "income-image"] as const;

export type UploadFolder = (typeof UPLOAD_FOLDERS)[number];

export const isUploadFolder = (value: string): value is UploadFolder =>
  (UPLOAD_FOLDERS as readonly string[]).includes(value);
