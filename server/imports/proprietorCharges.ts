// The مالکانه charge import: one charge per row of the uploaded file. Called by
// the action in app/api/actions/import, which adds the session and role check.
// The page uploads the file in chunks; every chunk of one upload goes into one
// operation.

import { db } from "@/lib/db";
import {
  AddProprietorChargeData,
  addProprietorChargeSchema,
} from "@/schema/importSchema";
import { Prisma } from "@prisma/client";

export interface AddProprietorChargeResponse {
  message: string;
  addedShops: number; // added charges (name kept for useChunkedUpload compatibility)
  failedShops: number; // rows that failed
  processed: number;
  /** The operation this upload's charges are in, once one exists. The page
   *  sends it back with the next chunk so the whole file lands in one
   *  operation, and can be undone as one. */
  operationId?: string;
}

/**
 * A مالکانه charge per row, on the unit's current owner.
 *
 * Each chunk used to create its own operation, so one file became a dozen or
 * more operations — "شارژ مالکانه سال 1404" was 17 — and undoing an import meant
 * deleting each one. A chunk whose rows all failed still left an empty
 * operation behind. Now the first chunk that writes a charge creates the
 * operation, later chunks of the same upload pass its id back in, and a chunk
 * that writes nothing creates nothing.
 */
export async function importProprietorCharges(
  data: AddProprietorChargeData[],
  operationId?: string
): Promise<AddProprietorChargeResponse> {
  const processed = data.length;
  let failed = 0;

  const valid: AddProprietorChargeData[] = [];
  for (const row of data) {
    const validation = addProprietorChargeSchema.safeParse(row);
    if (validation.success) {
      valid.push(validation.data);
    } else {
      failed++;
      console.error(
        `[proprietor-charge] ❌ VALIDATION FAILED for plaque ${row.plaque}:`,
        JSON.stringify(validation.error.flatten().fieldErrors)
      );
    }
  }

  // Match the shops by plaque in one query; the charge goes to the owner.
  const shops = valid.length
    ? await db.shop.findMany({
        where: { plaque: { in: valid.map((row) => +row.plaque) } },
        select: { id: true, plaque: true, ownerId: true, ownerName: true },
      })
    : [];
  const shopByPlaque = new Map(shops.map((shop) => [shop.plaque, shop]));

  const drafts: Omit<
    Prisma.ChargeCreateManyInput,
    "operationId" | "operationName"
  >[] = [];
  for (const row of valid) {
    const shop = shopByPlaque.get(+row.plaque);
    if (!shop) {
      failed++;
      console.error(`[proprietor-charge] ❌ SHOP NOT FOUND for plaque ${row.plaque}`);
      continue;
    }
    drafts.push({
      amount: row.amount,
      date: row.date,
      daysCount: 0,
      title: row.title,
      plaque: shop.plaque,
      shopId: shop.id,
      personId: shop.ownerId,
      personName: shop.ownerName,
      proprietor: true,
      description: row.description,
    });
  }

  const result = (added: number, id?: string): AddProprietorChargeResponse => ({
    addedShops: added,
    failedShops: failed,
    processed,
    operationId: id,
    message: `Chunk processed: ${added} added, ${failed} failed out of ${processed}.`,
  });

  if (drafts.length === 0) {
    return result(0, operationId);
  }

  const id = await db.$transaction(async (tx) => {
    const operation = operationId
      ? await tx.operation.findFirst({
          where: { id: operationId, deleted: false },
        })
      : await tx.operation.create({
          data: {
            // Title/date are shared across the upload (set once on the page).
            title: data[0]?.title || "ثبت شارژ مالکانه از فایل",
            date: data[0]?.date || new Date().toISOString(),
          },
        });

    if (!operation) {
      // Deleted while the upload was running: stop rather than write charges
      // into an operation that no longer shows up.
      throw new Error("عملیات این بارگذاری حذف شده است؛ بارگذاری را دوباره شروع کنید.");
    }

    await tx.charge.createMany({
      data: drafts.map((draft) => ({
        ...draft,
        operationId: operation.id,
        operationName: operation.title,
      })),
    });

    return operation.id;
  });

  return result(drafts.length, id);
}
