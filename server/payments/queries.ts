// Payment reads. Called by the actions in app/api/actions/payment, which add
// the session and role check.

import { db } from "@/lib/db";
import { BALANCE_BUCKETS } from "@/utils/dashboardStats";
import {
  LedgerPage,
  PaymentListOptions,
  ledgerDateCondition,
  ledgerSearchConditions,
  sanitizePaging,
} from "@/utils/ledgerListQuery";
import { errorMSG, successMSG } from "@/utils/messages";
import { Payment, PaymentType, Prisma } from "@prisma/client";
import { resolveShopPersonAtDate } from "./occupant";

export interface FindPaymentResponse {
  success: boolean;
  message: string;
  payments?: Payment[];
}

export async function findAllPayments(): Promise<FindPaymentResponse> {
  const payments = await db.payment.findMany({ orderBy: { date: "desc" } });

  return {
    success: true,
    message: successMSG.paymentCreated,
    payments,
  };
}

export async function findPaymentsByPerson(
  personId: string
): Promise<FindPaymentResponse> {
  const payments = await db.payment.findMany({
    where: { personId },
    orderBy: { date: "desc" },
  });

  return {
    success: true,
    message: successMSG.paymentFinded,
    payments,
  };
}

export async function findPaymentsByShop(
  shopId: string
): Promise<FindPaymentResponse> {
  const payments = await db.payment.findMany({
    where: { shopId },
    orderBy: { date: "desc" },
  });

  return {
    success: true,
    message: successMSG.paymentFinded,
    payments,
  };
}

/** One page of the all-payments list, newest first, with the total of every
 *  matching payment. Only the page travels to the browser, so the list stays
 *  quick as payments pile up month after month. */
export async function findPaymentsPage(
  options: PaymentListOptions
): Promise<LedgerPage<Payment>> {
  const { page, limit, skip } = sanitizePaging(options.page, options.limit);
  const type =
    options.type && Object.values(PaymentType).includes(options.type)
      ? options.type
      : undefined;

  const where: Prisma.PaymentWhereInput = {
    AND: ledgerSearchConditions(options.search),
    date: ledgerDateCondition(options.from, options.to),
    type,
  };

  const [rows, totalCount, sum] = await db.$transaction([
    db.payment.findMany({
      where,
      orderBy: [{ date: "desc" }, { plaque: "asc" }, { id: "asc" }],
      skip,
      take: limit,
    }),
    db.payment.count({ where }),
    db.payment.aggregate({ where, _sum: { amount: true } }),
  ]);

  return {
    rows,
    totalCount,
    totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    currentPage: page,
    totalAmount: sum._sum.amount ?? 0,
  };
}

export interface PaymentBucketPreview {
  /** Who the payment would belong to in each bucket, resolved on the payment's
   *  own date. Null for a bucket this shop type has no list for. */
  proprietorPersonName: string | null;
  monthlyPersonName: string | null;
  /** False when no ShopHistory row covers the payment date, so the answer fell
   *  back to the shop's current state and is a guess rather than a record. */
  fromHistory: boolean;
}

/**
 * Both answers the "also change the person" checkbox could produce, fetched
 * once when the dialog opens so toggling the bucket does not re-query.
 */
export async function getPaymentBucketPreview(
  paymentId: string
): Promise<PaymentBucketPreview> {
  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    select: { date: true, shopId: true },
  });

  if (!payment) {
    throw new Error(errorMSG.paymentNotFound);
  }

  const shop = await db.shop.findUnique({
    where: { id: payment.shopId },
    select: {
      id: true,
      type: true,
      ownerId: true,
      ownerName: true,
      renterId: true,
      renterName: true,
    },
  });

  if (!shop) {
    throw new Error(errorMSG.shopNotFound);
  }

  const monthlyAvailable = BALANCE_BUCKETS.monthly.types.includes(shop.type);

  const [asProprietor, asMonthly] = await Promise.all([
    resolveShopPersonAtDate(db, shop, payment.date, true),
    monthlyAvailable
      ? resolveShopPersonAtDate(db, shop, payment.date, false)
      : null,
  ]);

  return {
    proprietorPersonName: asProprietor.personName,
    monthlyPersonName: asMonthly?.personName ?? null,
    // The proprietor branch short-circuits without reading history on
    // STORE/OFFICE, so the monthly lookup is the one that says whether the date
    // is actually covered.
    fromHistory: asMonthly?.fromHistory ?? asProprietor.fromHistory,
  };
}
