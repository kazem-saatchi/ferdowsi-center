// Changing or removing a recorded payment. Called by the actions in
// app/api/actions/payment, which add the session and role check.

import { db } from "@/lib/db";
import { BALANCE_BUCKETS } from "@/utils/dashboardStats";
import { errorMSG, successMSG } from "@/utils/messages";
import { resolveShopPersonAtDate } from "./occupant";

export interface DeletePaymentResponse {
  success: boolean;
  message: string;
  shopId: string;
  personId: string;
}

export async function deletePayment(
  paymentId: string
): Promise<DeletePaymentResponse> {
  const payment = await db.payment.findUnique({ where: { id: paymentId } });

  if (!payment) {
    throw new Error(errorMSG.paymentNotFound);
  }

  // Delete Payment, and release the bank transaction it consumed in the same
  // transaction. Without the release the row stays `registered = true` and
  // points at a deleted Payment: it is filtered out of /card-transfer (which
  // requires `registered: false`), so the money sits in the bank, absent from
  // every balance, and can never be re-registered through the UI.
  await db.$transaction(async (prisma) => {
    await prisma.payment.delete({ where: { id: paymentId } });

    if (payment.bankTransactionId) {
      // `referenceId: paymentId` guards against clobbering a link that was
      // since re-pointed at another record.
      await prisma.bankTransaction.updateMany({
        where: {
          id: payment.bankTransactionId,
          referenceId: paymentId,
        },
        data: {
          registered: false,
          referenceId: null,
          referenceType: null,
        },
      });
    }
  });

  return {
    success: true,
    message: successMSG.paymentDeleted,
    personId: payment.personId,
    shopId: payment.shopId,
  };
}

export interface UpdatePaymentUserProps {
  userId: string;
  shopId: string;
  paymentId: string;
}

/** Move a payment to another person, on the same shop. */
export async function reassignPayment(data: UpdatePaymentUserProps) {
  const { userId, paymentId } = data;

  const user = await db.person.findUnique({
    where: { id: userId },
  });

  if (!user) {
    throw new Error(errorMSG.userNotFound);
  }

  const payment = await db.payment.findUnique({
    where: { id: paymentId },
  });

  if (!payment) {
    throw new Error(errorMSG.paymentNotFound);
  }

  if (payment.shopId !== data.shopId) {
    throw new Error(errorMSG.shopIdMismatch);
  }

  await db.payment.update({
    where: { id: paymentId },
    data: {
      personId: userId,
      personName: `${user.firstName} ${user.lastName}`,
    },
  });

  return {
    success: true,
    message: successMSG.paymentUpdated,
  };
}

export interface UpdatePaymentProprietorProps {
  paymentId: string;
  shopId: string;
  /** The bucket to move the payment into: true = مالکانه, false = ماهانه. */
  proprietor: boolean;
  /** Also move the payment to the person this bucket implies. Resolved on the
   *  payment's own date, never on the shop's current occupant — see below. */
  reassignPerson: boolean;
}

/**
 * Moves a payment between the monthly and مالکانه balance lists.
 *
 * The bucket is normally decided when the payment is created: the card-transfer
 * flow derives it from which bank card received the money
 * (registerCardTransfer), which is wrong whenever a tenant pays one charge into
 * the other card. Until now the only repair was to delete the payment and
 * re-enter it by hand, which detached it from its bank row.
 *
 * Balances are live `groupBy` sums over (shopId, proprietor), so flipping the
 * flag is all that is needed to correct every balance list. Two things have to
 * travel with it, and both are easy to miss:
 *
 *  1. The bank row records the bucket too, as its category — both registration
 *     paths write `proprietor ? "YEARLY" : "MONTHLY"`. Left alone it keeps the
 *     old category and the bank report disagrees with the balance page.
 *
 *  2. On پارکینگ and تابلو there is no monthly list at all: every balance list
 *     for those types counts `proprietor: true` only. Moving such a payment to
 *     monthly would not move it to another list, it would remove it from all of
 *     them — the money would silently disappear. Rejected below.
 */
export async function movePaymentBucket(data: UpdatePaymentProprietorProps) {
  const { paymentId, shopId, proprietor, reassignPerson } = data;

  return db.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({ where: { id: paymentId } });

    if (!payment) {
      throw new Error(errorMSG.paymentNotFound);
    }

    // The shop comes from the page the admin is looking at; refuse if it does
    // not match the payment, the same way reassignPayment does.
    if (payment.shopId !== shopId) {
      throw new Error(errorMSG.shopIdMismatch);
    }

    const shop = await tx.shop.findUnique({
      where: { id: shopId },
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

    // Read from BALANCE_BUCKETS rather than restating the type list, so this
    // guard cannot drift away from the lists it is protecting.
    if (!proprietor && !BALANCE_BUCKETS.monthly.types.includes(shop.type)) {
      throw new Error(errorMSG.monthlyBucketUnavailable);
    }

    // مالکانه follows ownership, monthly follows occupancy — and occupancy is
    // resolved on the payment's date, not today's renter. A payment made in
    // خرداد belongs to whoever held the unit in خرداد, even if it changed hands
    // since. This is the same function the automatic registration uses, so the
    // result matches what would have been written had the bucket been right
    // from the start.
    const reassigned = reassignPerson
      ? await resolveShopPersonAtDate(tx, shop, payment.date, proprietor)
      : null;

    await tx.payment.update({
      where: { id: paymentId },
      data: {
        proprietor,
        ...(reassigned
          ? { personId: reassigned.personId, personName: reassigned.personName }
          : {}),
      },
    });

    if (payment.bankTransactionId) {
      await tx.bankTransaction.update({
        where: { id: payment.bankTransactionId },
        data: { category: proprietor ? "YEARLY" : "MONTHLY" },
      });
    }

    return {
      success: true,
      message: successMSG.paymentUpdated,
    };
  });
}
