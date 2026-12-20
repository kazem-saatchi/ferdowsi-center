// One unit's balance: its ledger, its totals and each person's share. Called
// by the actions in app/api/actions/balance (and the user dashboard), which add
// the session check; the per-unit access check is here.

import { db } from "@/lib/db";
import {
  ChargePaymentData,
  PersonBalanceByShopData,
  ShopBalanceData,
} from "@/schema/balanceSchema";
import { GetChargeByShopData } from "@/schema/chargeSchema";
import { PersonInfoSafe, SafePerson } from "@/schema/personSchema";
import { errorMSG, successMSG } from "@/utils/messages";
import {
  getPersonNameMap,
  withCurrentPersonNames,
} from "@/utils/personNames";
import { Charge, Payment, Shop, ShopType } from "@prisma/client";
import { lastBankTransactionDate } from "./statement";

/** A unit's ledger is visible to its owner, its renter, and staff. */
export function assertCanViewShop(
  shop: Pick<Shop, "ownerId" | "renterId">,
  viewer: SafePerson
) {
  if (
    shop.ownerId !== viewer.id &&
    shop.renterId !== viewer.id &&
    viewer.role !== "ADMIN" &&
    viewer.role !== "MANAGER"
  ) {
    throw new Error(errorMSG.unauthorized);
  }
}

const sumAmounts = (rows: { amount: number }[]) =>
  rows.reduce((total, row) => total + row.amount, 0);

export interface ShopBalanceResponce {
  chargeList: Charge[];
  paymentList: Payment[];
  shopBalance: ShopBalanceData;
}

/** A unit's full ledger, newest first, with its totals split into monthly and
 *  مالکانه. */
export async function calculateShopBalance({
  plaque,
  shopId,
}: {
  shopId: string;
  plaque: number;
}): Promise<ShopBalanceResponce> {
  const [chargeList, paymentList] = await Promise.all([
    db.charge.findMany({
      where: { shopId: shopId },
      orderBy: [{ date: "desc" }],
    }),
    db.payment.findMany({
      where: { shopId: shopId },
      orderBy: { date: "desc" },
    }),
  ]);

  const totalCharge = sumAmounts(chargeList);
  const totalPayment = sumAmounts(paymentList);

  return {
    chargeList,
    paymentList,
    shopBalance: {
      plaque,
      shopId,
      totalCharge,
      totalPayment,
      balance: totalCharge - totalPayment,
      totalChargeMonthly: sumAmounts(chargeList.filter((c) => !c.proprietor)),
      totalChargeYearly: sumAmounts(chargeList.filter((c) => c.proprietor)),
      totalPaymentMonthly: sumAmounts(paymentList.filter((p) => !p.proprietor)),
      totalPaymentYearly: sumAmounts(paymentList.filter((p) => p.proprietor)),
    },
  };
}

/** The slice of a unit's ledger booked to one person. */
export async function calculatePersonBalanceByShop({
  personId,
  personName,
  shopId,
  plaque,
}: {
  personId: string;
  personName: string;
  shopId: string;
  plaque: number;
}): Promise<PersonBalanceByShopData> {
  const [chargeList, paymentList] = await Promise.all([
    db.charge.findMany({
      where: { shopId, personId },
      orderBy: [{ date: "desc" }],
    }),
    db.payment.findMany({
      where: { shopId, personId },
      orderBy: { date: "desc" },
    }),
  ]);

  const totalCharge = sumAmounts(chargeList);
  const totalPayment = sumAmounts(paymentList);

  return {
    plaque,
    shopId,
    personId,
    personName,
    totalCharge,
    totalPayment,
    balance: totalCharge - totalPayment,
  };
}

/**
 * Each person's slice of a unit's ledger, from the ledger already loaded.
 *
 * Everyone with a charge OR a payment on the unit gets a row. Listing only the
 * people who were charged left out anyone who had only paid — a former
 * occupant settling up, or an owner paying rent on a board — so the rows did
 * not add up to the unit's balance.
 */
export function balancesByPerson(
  plaque: number,
  shopId: string,
  charges: Pick<Charge, "personId" | "personName" | "amount">[],
  payments: Pick<Payment, "personId" | "personName" | "amount">[],
  currentNames: Map<string, string>
): PersonBalanceByShopData[] {
  const rows = new Map<string, PersonBalanceByShopData>();
  const rowFor = (row: { personId: string; personName: string }) => {
    let person = rows.get(row.personId);
    if (!person) {
      person = {
        plaque,
        shopId,
        personId: row.personId,
        personName: currentNames.get(row.personId) ?? row.personName,
        totalCharge: 0,
        totalPayment: 0,
        balance: 0,
      };
      rows.set(row.personId, person);
    }
    return person;
  };

  for (const charge of charges) rowFor(charge).totalCharge += charge.amount;
  for (const payment of payments) rowFor(payment).totalPayment += payment.amount;

  return Array.from(rows.values(), (person) => ({
    ...person,
    balance: person.totalCharge - person.totalPayment,
  }));
}

export interface FindShopBalanceResponse {
  owner?: PersonInfoSafe;
  renter?: PersonInfoSafe;
  /** Id of the *current* renter. Anything charged to anyone else — the owner or
   *  a previous renter — is the owner's responsibility, because unpaid charges
   *  follow the shop. */
  renterId?: string | null;
  /** On kiosk, parking and board units the proprietor rows are rent, which the
   *  page labels and splits differently from مالکانه. */
  shopType?: ShopType;
  success: boolean;
  message: string;
  charges?: Charge[];
  payments?: Payment[];
  shopBalance?: ShopBalanceData;
  personsBalance?: PersonBalanceByShopData[];
  ownerChargeList: ChargePaymentData[];
  ownerPaymentList: ChargePaymentData[];
  renterChargeList: ChargePaymentData[];
  renterPaymentList: ChargePaymentData[];
  /** Newest bank statement row in the database. Reports print it so the reader
   *  knows payments made after that date are not reflected yet. */
  lastBankTransactionDate?: Date;
}

const chargeRow = (charge: Charge): ChargePaymentData => ({
  id: charge.id,
  amount: charge.amount,
  title: charge.title,
  date: charge.date,
  proprietor: charge.proprietor,
});

const paymentRow = (payment: Payment): ChargePaymentData => ({
  id: payment.id,
  amount: payment.amount,
  title: "",
  date: payment.date,
  proprietor: payment.proprietor,
  bankTransactionId: payment.bankTransactionId ?? undefined,
});

/** The balance page of one unit: its ledger, its totals, the split between
 *  owner and current renter, and each person's balance on it. */
export async function getShopBalance(
  data: GetChargeByShopData,
  viewer: SafePerson
): Promise<FindShopBalanceResponse> {
  const { shopId } = data;

  const shop = await db.shop.findUnique({ where: { id: shopId } });

  if (!shop) {
    throw new Error(errorMSG.shopNotFound);
  }

  assertCanViewShop(shop, viewer);

  const personSelect = { firstName: true, lastName: true, phoneOne: true };
  const [owner, renter] = await Promise.all([
    db.person.findUnique({ where: { id: shop.ownerId }, select: personSelect }),
    shop.renterId
      ? db.person.findUnique({
          where: { id: shop.renterId },
          select: personSelect,
        })
      : null,
  ]);

  const { chargeList, paymentList, shopBalance } = await calculateShopBalance({
    shopId,
    plaque: shop.plaque,
  });

  // The rows carry a denormalized personName. One shop's charges and payments
  // touch a handful of persons at most, so resolving their current names costs
  // a single extra query and keeps the report right even if a stored copy
  // drifted before the rename cascade existed.
  const personNames = await getPersonNameMap([
    ...chargeList.map((charge) => charge.personId),
    ...paymentList.map((payment) => payment.personId),
  ]);

  // Debt follows the shop: whatever was not booked to the current renter is
  // the owner's, including a previous renter's arrears.
  const isRenters = (row: { personId: string }) =>
    !!shop.renterId && row.personId === shop.renterId;

  const personsBalance = balancesByPerson(
    shop.plaque,
    shopId,
    chargeList,
    paymentList,
    personNames
  );

  return {
    owner: owner ?? undefined,
    renter: renter ?? undefined,
    renterId: shop.renterId,
    shopType: shop.type,
    success: true,
    message: successMSG.balancesFound,
    lastBankTransactionDate: await lastBankTransactionDate(),
    charges: withCurrentPersonNames(chargeList, personNames),
    payments: withCurrentPersonNames(paymentList, personNames),
    shopBalance,
    personsBalance,
    ownerChargeList: chargeList.filter((c) => !isRenters(c)).map(chargeRow),
    ownerPaymentList: paymentList.filter((p) => !isRenters(p)).map(paymentRow),
    renterChargeList: chargeList.filter(isRenters).map(chargeRow),
    renterPaymentList: paymentList.filter(isRenters).map(paymentRow),
  };
}

interface DetailRow {
  id: string;
  amount: number;
  date: Date;
  description: string;
  personId: string;
  personName: string;
  proprietor: boolean;
  title: string;
}

export interface ShopFinancialDetailResponse {
  success: boolean;
  shop?: Shop;
  payments?: (DetailRow & { bankTransactionId: string | null })[];
  charges?: DetailRow[];
}

/** A unit's charges and payments, unsorted, with current person names. */
export async function getShopFinancialDetail(
  shopId: string,
  viewer: SafePerson
): Promise<ShopFinancialDetailResponse> {
  const shop = await db.shop.findUnique({ where: { id: shopId } });

  if (!shop) {
    return { success: false };
  }

  assertCanViewShop(shop, viewer);

  const detailSelect = {
    id: true,
    amount: true,
    date: true,
    description: true,
    personId: true,
    personName: true,
    proprietor: true,
    title: true,
  };

  const [payments, charges] = await Promise.all([
    db.payment.findMany({
      where: { shopId: shop.id },
      select: { ...detailSelect, bankTransactionId: true },
    }),
    db.charge.findMany({ where: { shopId: shop.id }, select: detailSelect }),
  ]);

  // personName on these rows is a denormalized copy; resolve the persons'
  // current names in one query so a rename shows up here too.
  const personNames = await getPersonNameMap([
    ...charges.map((charge) => charge.personId),
    ...payments.map((payment) => payment.personId),
  ]);

  return {
    success: true,
    shop,
    payments: withCurrentPersonNames(payments, personNames),
    charges: withCurrentPersonNames(charges, personNames),
  };
}
