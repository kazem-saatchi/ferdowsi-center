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
  Operation,
  Prisma,
  ShopChargeReference,
  ShopHistory,
} from "@prisma/client";
import { parseOrThrow } from "@/server/validation";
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

function createOperation(title: string, date: string) {
  return db.operation.create({ data: { date, title } });
}

/**
 * One shop's charge rows for a window: its total split over its own spans by
 * days, each slice billed to whoever held the span.
 */
function prorateShopCharges(
  histories: ShopHistory[],
  window: BillingWindow,
  totalAmount: number,
  totalDays: number,
  operation: Operation,
  kind: ChargeKind
): Prisma.ChargeCreateManyInput[] {
  return prorateWindow(histories, window, totalAmount, totalDays).map(
    ({ span: history, days, startDate, amount }) => ({
      title: operation.title,
      amount,
      shopId: history.shopId,
      plaque: history.plaque,
      personId: history.personId,
      personName: history.personName,
      date: startDate,
      operationId: operation.id,
      operationName: operation.title,
      daysCount: days,
      ...kind,
    })
  );
}

/**
 * Charge rows for every shop that has spans in the window. Each shop's total
 * is split only among that shop's own spans, so the per-shop slices always sum
 * back to that shop's reference total. Shops without a positive reference are
 * skipped.
 */
function prorateAcrossShops(
  histories: ShopHistory[],
  references: ShopChargeReference[],
  window: BillingWindow,
  totalDays: number,
  operation: Operation,
  kind: ChargeKind,
  missingReferenceWarning: (shopId: string) => string
): Prisma.ChargeCreateManyInput[] {
  const historiesByShop = histories.reduce<Map<string, ShopHistory[]>>(
    (acc, history) => {
      const list = acc.get(history.shopId) ?? [];
      list.push(history);
      acc.set(history.shopId, list);
      return acc;
    },
    new Map()
  );

  const charges: Prisma.ChargeCreateManyInput[] = [];

  for (const [shopId, shopHistories] of Array.from(historiesByShop.entries())) {
    const reference = references.find((ref) => ref.shopId === shopId);

    if (!reference || reference.totalAmount <= 0) {
      console.warn(missingReferenceWarning(shopId));
      continue;
    }

    charges.push(
      ...prorateShopCharges(
        shopHistories,
        window,
        reference.totalAmount,
        totalDays,
        operation,
        kind
      )
    );
  }

  return charges;
}

async function insertCharges(charges: Prisma.ChargeCreateManyInput[]) {
  if (!charges.length) {
    throw new Error(errorMSG.noChargeGenerated);
  }

  await db.$transaction(async (prisma) => {
    await prisma.charge.createMany({ data: charges });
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

  const operation = await createOperation(title, new Date().toISOString());

  await insertCharges(
    prorateShopCharges(
      histories,
      window,
      reference.totalAmount,
      totalDays,
      operation,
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

  const operation = await createOperation(title, new Date().toISOString());

  const references = await db.shopChargeReference.findMany({
    where: { proprietor: false },
  });

  if (!references.length) {
    throw new Error(MISSING_REFERENCE_LIST);
  }

  await insertCharges(
    prorateAcrossShops(
      histories,
      references,
      window,
      totalDays,
      operation,
      { proprietor: false },
      (shopId) => `No monthly charge found for shop ${shopId}`
    )
  );

  return { success: true, message: successMSG.chargesCreated };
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

  const operation = await createOperation(title, new Date().toISOString());

  const references = await db.shopChargeReference.findMany({
    where: { proprietor: true, forRent: true },
  });

  if (!references.length) {
    throw new Error(MISSING_REFERENCE_LIST);
  }

  await insertCharges(
    prorateAcrossShops(
      histories.filter(isRentBillableHistory),
      references,
      window,
      totalDays,
      operation,
      { proprietor: true, forRent: true },
      (shopId) => `*** No Rent Reference found for shop ${shopId} ***`
    )
  );

  return { success: true, message: successMSG.chargesCreated };
}

/** The annual مالکانه charge of every office and store, billed to the owner. */
export async function createAnnualProprietorCharges(
  data: AddAnnualChargeAllShopsData
): Promise<ChargeWriteResult> {
  const { year, title } = parseOrThrow(addAnnualChargeAllShopsSchema, data);

  const currentTime = new Date().toISOString();
  const operation = await createOperation(title, currentTime);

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

  const charges = shops.map<Prisma.ChargeCreateManyInput>((shop) => ({
    title: `شارژ مالکانه ${toPersianDigits(year)}`,
    amount: referenceByShop[shop.id]?.totalAmount,
    shopId: shop.id,
    plaque: shop.plaque,
    personId: shop.ownerId,
    personName: shop.ownerName,
    date: currentTime,
    operationId: operation.id,
    operationName: operation.title,
    daysCount: 365,
    proprietor: true,
  }));

  await insertCharges(charges);

  return { success: true, message: successMSG.chargesCreated };
}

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

  await db.$transaction(async (prisma) => {
    const operation = await prisma.operation.create({
      data: { date: isoDate, title },
    });

    await prisma.charge.create({
      data: {
        amount,
        date: isoDate,
        daysCount: 0,
        title,
        operationName: operation.title,
        plaque: shop.plaque,
        shopId: shop.id,
        personId: person.id,
        personName: `${person.firstName} ${person.lastName}`,
        operationId: operation.id,
        proprietor,
        description,
      },
    });
  });

  return { success: true, message: successMSG.chargesCreated };
}

/** The same set amount on each listed shop, billed to each shop's owner. */
export async function createChargeByAmountForShops(
  data: AddChargeByAmountToShopListData
): Promise<ChargeWriteResult> {
  const { date, amount, shopIdList, title, proprietor, description } =
    parseOrThrow(addChargeByAmountToShopListSchema, data);

  const isoDate = date.toISOString();

  const operation = await createOperation(title, isoDate);

  const shops = await db.shop.findMany({ where: { id: { in: shopIdList } } });

  if (shops.length !== shopIdList.length) {
    throw new Error(errorMSG.shopNotFound);
  }

  const chargeData = shops.map((shop) => ({
    amount,
    date: isoDate,
    daysCount: 0,
    title,
    operationName: operation.title,
    plaque: shop.plaque,
    shopId: shop.id,
    personId: shop.ownerId,
    personName: shop.ownerName,
    operationId: operation.id,
    proprietor,
    description,
  }));

  const charges = await db.charge.createMany({ data: chargeData });

  if (charges.count !== chargeData.length) {
    throw new Error(errorMSG.chargeCreationFailed);
  }

  return { success: true, message: successMSG.chargesCreated };
}
