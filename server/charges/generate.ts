// Charge generators: every way a charge row is created. Called by the actions
// in app/api/actions/charge, which add the session and role check.

import { db } from "@/lib/db";
import {
  AddAnnualChargeAllShopsData,
  AddChargeAllShopsData,
  AddChargeByAmountData,
  AddChargeByAmountToShopListData,
  AddChargeByShopData,
  addAnnualChargeAllShopsSchema,
  addChargeAllShopsSchema,
  addChargeByAmountSchema,
  addChargeByAmountToShopListSchema,
  addChargeByShopSchema,
} from "@/schema/chargeSchema";
import { toPersianDigits } from "@/utils/formatNumber";
import { errorMSG, successMSG } from "@/utils/messages";
import {
  Prisma,
  ShopChargeReference,
  ShopHistory,
} from "@prisma/client";
import { parseOrThrow } from "@/server/validation";
import { hasMonthlyBucket } from "@/utils/dashboardStats";
import { getRelatedHistories, isRentBillableHistory } from "./histories";
import { BillingWindow, prorateWindow } from "./proration";

export interface ChargeWriteResult {
  success: boolean;
  message: string;
}

/** Which ledger a generated row belongs to. */
interface ChargeKind {
  proprietor: boolean;
  forRent?: boolean;
}

const MISSING_REFERENCE_LIST =
  "لیست مرجع شارژ پیدا نشد. ابتدا لیست مرجع را بسازید.";

/** The occupancy spans of the window and its length in days, or throw. */
async function loadWindowHistories(window: BillingWindow, shopId?: string) {
  const { data, totalDays, success, message } = await getRelatedHistories({
    ...window,
    shopId,
  });

  if (!success) {
    throw new Error(message);
  }

  if (!data || !totalDays) {
    throw new Error(errorMSG.noRelevantHistory);
  }

  return { histories: data, totalDays };
}

/** A charge row before its operation exists: the operation is created in the
 *  same transaction as the rows, so a run that fails leaves neither behind. */
type DraftCharge = Omit<
  Prisma.ChargeCreateManyInput,
  "operationId" | "operationName"
>;

/**
 * One shop's charge rows for a window: its total split over its own spans by
 * days, each slice billed to whoever held the span.
 */
function prorateShopCharges(
  histories: ShopHistory[],
  window: BillingWindow,
  totalAmount: number,
  totalDays: number,
  title: string,
  kind: ChargeKind
): DraftCharge[] {
  return prorateWindow(histories, window, totalAmount, totalDays).map(
    ({ span: history, days, startDate, amount }) => ({
      title,
      amount,
      shopId: history.shopId,
      plaque: history.plaque,
      personId: history.personId,
      personName: history.personName,
      date: startDate,
      daysCount: days,
      ...kind,
    })
  );
}

/**
 * Charge rows for every shop that has spans in the window. Each shop's total
 * is split only among that shop's own spans, so the per-shop slices always sum
 * back to that shop's reference total. Shops without a positive reference are
 * skipped, and those `expectsReference` says should have had one come back as
 * plaques, so the run can name them instead of leaving them out unseen.
 */
function prorateAcrossShops(
  histories: ShopHistory[],
  references: ShopChargeReference[],
  window: BillingWindow,
  totalDays: number,
  title: string,
  kind: ChargeKind,
  expectsReference: (history: ShopHistory) => boolean
): { charges: DraftCharge[]; skippedPlaques: number[] } {
  const historiesByShop = histories.reduce<Map<string, ShopHistory[]>>(
    (acc, history) => {
      const list = acc.get(history.shopId) ?? [];
      list.push(history);
      acc.set(history.shopId, list);
      return acc;
    },
    new Map()
  );

  const charges: DraftCharge[] = [];
  const skipped = new Set<number>();

  for (const [shopId, shopHistories] of Array.from(historiesByShop.entries())) {
    const reference = references.find((ref) => ref.shopId === shopId);

    if (!reference || reference.totalAmount <= 0) {
      if (shopHistories.some(expectsReference)) {
        skipped.add(shopHistories[0].plaque);
      }
      continue;
    }

    charges.push(
      ...prorateShopCharges(
        shopHistories,
        window,
        reference.totalAmount,
        totalDays,
        title,
        kind
      )
    );
  }

  return {
    charges,
    skippedPlaques: Array.from(skipped).sort((a, b) => a - b),
  };
}

/** The run's success message, naming the units it left out for want of a
 *  reference. */
function withSkipped(
  plaques: number[],
  describe: (plaques: number[]) => string
): string {
  return plaques.length
    ? `${successMSG.chargesCreated} ${describe(plaques)}`
    : successMSG.chargesCreated;
}

/**
 * Create the operation and its charge rows together, or neither. Refuses an
 * empty batch before anything is written.
 */
async function insertChargesWithOperation(
  operationData: { title: string; date: string },
  charges: DraftCharge[]
) {
  if (!charges.length) {
    throw new Error(errorMSG.noChargeGenerated);
  }

  await db.$transaction(async (prisma) => {
    const operation = await prisma.operation.create({ data: operationData });
    await prisma.charge.createMany({
      data: charges.map((charge) => ({
        ...charge,
        operationId: operation.id,
        operationName: operation.title,
      })),
    });
  });
}

/** The monthly charge of one shop for a date range. */
export async function createChargeByShop(
  data: AddChargeByShopData
): Promise<ChargeWriteResult> {
  const { startDate, endDate, shopId, title } = parseOrThrow(
    addChargeByShopSchema,
    data
  );
  const window = { startDate, endDate };

  const { histories, totalDays } = await loadWindowHistories(window, shopId);

  const reference = await db.shopChargeReference.findFirst({
    where: { shopId, proprietor: false },
  });

  if (!reference) {
    throw new Error(errorMSG.shopChargeReferenceNotFound);
  }

  await insertChargesWithOperation(
    { title, date: new Date().toISOString() },
    prorateShopCharges(
      histories,
      window,
      reference.totalAmount,
      totalDays,
      title,
      { proprietor: false }
    )
  );

  return { success: true, message: successMSG.chargesCreated };
}

/** The monthly charge of every shop for a date range. */
export async function createMonthlyChargesForAllShops(
  data: AddChargeAllShopsData
): Promise<ChargeWriteResult> {
  const { startDate, endDate, title } = parseOrThrow(
    addChargeAllShopsSchema,
    data
  );
  const window = { startDate, endDate };

  const { histories, totalDays } = await loadWindowHistories(window);

  const references = await db.shopChargeReference.findMany({
    where: { proprietor: false },
  });

  if (!references.length) {
    throw new Error(MISSING_REFERENCE_LIST);
  }

  const { charges, skippedPlaques } = prorateAcrossShops(
    histories,
    references,
    window,
    totalDays,
    title,
    { proprietor: false },
    // Parking, board and storage have no monthly charge: not a gap.
    (history) => hasMonthlyBucket(history.shopType)
  );

  await insertChargesWithOperation(
    { title, date: new Date().toISOString() },
    charges
  );

  return {
    success: true,
    message: withSkipped(skippedPlaques, monthlySkippedMessage),
  };
}

/**
 * The rent of every rentable unit (kiosk, parking, board, storage) for a date
 * range, billed only to the renter spans — see isRentBillableHistory.
 */
export async function createRentChargesForRentableUnits(
  data: AddChargeAllShopsData
): Promise<ChargeWriteResult> {
  const { startDate, endDate, title } = parseOrThrow(
    addChargeAllShopsSchema,
    data
  );
  const window = { startDate, endDate };

  const { histories, totalDays } = await loadWindowHistories(window);

  const references = await db.shopChargeReference.findMany({
    where: { proprietor: true, forRent: true },
  });

  if (!references.length) {
    throw new Error(MISSING_REFERENCE_LIST);
  }

  const { charges, skippedPlaques } = prorateAcrossShops(
    histories.filter(isRentBillableHistory),
    references,
    window,
    totalDays,
    title,
    { proprietor: true, forRent: true },
    // Only renter spans of rentable units are left, and each should be billed.
    () => true
  );

  await insertChargesWithOperation(
    { title, date: new Date().toISOString() },
    charges
  );

  return {
    success: true,
    message: withSkipped(skippedPlaques, rentSkippedMessage),
  };
}

/** The annual مالکانه charge of every office and store, billed to the owner. */
export async function createAnnualProprietorCharges(
  data: AddAnnualChargeAllShopsData
): Promise<ChargeWriteResult> {
  const { year, title } = parseOrThrow(addAnnualChargeAllShopsSchema, data);

  const currentTime = new Date().toISOString();

  const shops = await db.shop.findMany({
    where: { OR: [{ type: "OFFICE" }, { type: "STORE" }] },
  });

  const references = await db.shopChargeReference.findMany({
    where: { proprietor: true, forRent: false },
  });
  const referenceByShop = references.reduce(
    (acc, item) => {
      acc[item.shopId] = item;
      return acc;
    },
    {} as Record<string, ShopChargeReference>
  );

  // A shop with no positive annual reference cannot be billed. It used to put
  // `amount: undefined` in the batch, and Prisma rejected the whole run.
  const billable = shops.filter(
    (shop) => (referenceByShop[shop.id]?.totalAmount ?? 0) > 0
  );
  const skippedPlaques = shops
    .filter((shop) => !billable.includes(shop))
    .map((shop) => shop.plaque)
    .sort((a, b) => a - b);

  const charges = billable.map<DraftCharge>((shop) => ({
    title: `شارژ مالکانه ${toPersianDigits(year)}`,
    amount: referenceByShop[shop.id].totalAmount,
    shopId: shop.id,
    plaque: shop.plaque,
    personId: shop.ownerId,
    personName: shop.ownerName,
    date: currentTime,
    daysCount: 365,
    proprietor: true,
  }));

  await insertChargesWithOperation({ title, date: currentTime }, charges);

  return {
    success: true,
    message: withSkipped(skippedPlaques, annualSkippedMessage),
  };
}

/** Tells the admin which shops a run left out, so none is missed. */
const skippedMessage = (reference: string) => (plaques: number[]): string =>
  `برای این پلاک‌ها ${reference} پیدا نشد و شارژی ثبت نشد: ${plaques
    .map((plaque) => toPersianDigits(plaque))
    .join("، ")}`;

export const annualSkippedMessage = skippedMessage("مرجع شارژ مالکانه");
export const monthlySkippedMessage = skippedMessage("مرجع شارژ ماهانه");
/** A rented unit with no rent reference, or a rent amount of 0. */
export const rentSkippedMessage = skippedMessage("مرجع اجاره");

/** One charge of a set amount on one shop, billed to the chosen person. */
export async function createChargeByAmount(
  data: AddChargeByAmountData
): Promise<ChargeWriteResult> {
  const { date, amount, shopId, title, personId, proprietor, description } =
    parseOrThrow(addChargeByAmountSchema, data);

  const [shop, person] = await Promise.all([
    db.shop.findUnique({ where: { id: shopId } }),
    db.person.findUnique({ where: { id: personId } }),
  ]);

  if (!shop) {
    throw new Error(errorMSG.shopNotFound);
  }

  if (!person) {
    throw new Error(errorMSG.personNotFound);
  }

  const isoDate = date.toISOString();

  await insertChargesWithOperation({ title, date: isoDate }, [
    {
      amount,
      date: isoDate,
      daysCount: 0,
      title,
      plaque: shop.plaque,
      shopId: shop.id,
      personId: person.id,
      personName: `${person.firstName} ${person.lastName}`,
      proprietor,
      description,
    },
  ]);

  return { success: true, message: successMSG.chargesCreated };
}

/** The same set amount on each listed shop, billed to each shop's owner. */
export async function createChargeByAmountForShops(
  data: AddChargeByAmountToShopListData
): Promise<ChargeWriteResult> {
  const { date, amount, shopIdList, title, proprietor, description } =
    parseOrThrow(addChargeByAmountToShopListSchema, data);

  const isoDate = date.toISOString();

  const shops = await db.shop.findMany({ where: { id: { in: shopIdList } } });

  if (shops.length !== shopIdList.length) {
    throw new Error(errorMSG.shopNotFound);
  }

  await insertChargesWithOperation(
    { title, date: isoDate },
    shops.map((shop) => ({
      amount,
      date: isoDate,
      daysCount: 0,
      title,
      plaque: shop.plaque,
      shopId: shop.id,
      personId: shop.ownerId,
      personName: shop.ownerName,
      proprietor,
      description,
    }))
  );

  return { success: true, message: successMSG.chargesCreated };
}
