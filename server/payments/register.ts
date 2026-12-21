// Payment registration: every way a payment (or a bounced transfer's
// charge-back) is created. Called by the actions in app/api/actions/payment,
// which add the session and role check.

import { db } from "@/lib/db";
import {
  AddPaymentByInfoData,
  addPaymentByBankIdData,
  addPaymentByBankIdSchema,
  addPaymentByInfoSchema,
} from "@/schema/paymentSchema";
import { toInt4Amount } from "@/utils/bankAmount";
import { claimBankTransaction } from "@/utils/bankRegistration";
import { unitPaymentCategory } from "@/utils/bankCategories";
import { errorMSG, successMSG } from "@/utils/messages";
import { hasMonthlyBucket } from "@/utils/dashboardStats";
import { BankTransaction, PaymentType, Prisma } from "@prisma/client";
import { parseOrThrow } from "@/server/validation";
import { resolveShopPersonAtDate } from "./occupant";

/** A bank-row registration that reports failure instead of throwing, so the
 *  operator sees the real reason on the row they clicked. */
export type BankRowRegistrationResult = {
  success: boolean;
  message: string;
  errorCode?: string;
};

export type CardPaymentResult = BankRowRegistrationResult & {
  paymentId?: string;
};

export type BouncedTransferResult = BankRowRegistrationResult & {
  chargeId?: string;
};

const PAYMENT_TYPE_TITLES: Record<PaymentType, string> = {
  CASH: "پرداخت نقدی",
  CHEQUE: "پرداخت با چک",
  POS_MACHINE: "پرداخت بوسیله کارتخوان",
  BANK_TRANSFER: "پرداخت کارت به کارت",
  OTHER: "روش پرداخت نامعلوم",
};

function paymentTitle(type: string): string {
  return PAYMENT_TYPE_TITLES[type as PaymentType] || "روش پرداخت نامعلوم";
}

/** The person and shop a manually entered payment names, or throw. Also
 *  refuses a monthly payment on a unit with no monthly list, where it would
 *  drop out of every balance — the same rule movePaymentBucket enforces. */
async function loadPersonAndShop(
  personId: string,
  shopId: string,
  proprietor: boolean
) {
  const [user, shop] = await Promise.all([
    db.person.findUnique({ where: { id: personId } }),
    db.shop.findUnique({ where: { id: shopId } }),
  ]);

  if (!user) {
    throw new Error(errorMSG.userNotFound);
  }

  if (!shop) {
    throw new Error(errorMSG.shopNotFound);
  }

  if (!proprietor && !hasMonthlyBucket(shop.type)) {
    throw new Error(errorMSG.monthlyBucketUnavailable);
  }

  return { user, shop };
}

/** A payment typed in by the admin: cash, cheque, POS or a transfer. */
export async function createPayment(data: AddPaymentByInfoData) {
  const {
    amount,
    date,
    personId,
    shopId,
    description,
    proprietor,
    receiptImageUrl,
    type,
  } = parseOrThrow(addPaymentByInfoSchema, data);

  const { user, shop } = await loadPersonAndShop(
    personId,
    shopId,
    proprietor
  );

  if (amount <= 0) {
    throw new Error(errorMSG.invalidAmount);
  }

  await db.payment.create({
    data: {
      amount,
      personName: `${user.firstName} ${user.lastName}`,
      plaque: shop.plaque,
      date: new Date(date).toISOString(),
      description,
      proprietor,
      receiptImageUrl,
      type: type as PaymentType,
      title: paymentTitle(type),
      shop: { connect: { id: shop.id } },
      person: { connect: { id: user.id } },
    },
  });

  return {
    message: successMSG.paymentCreated,
  };
}

/** A payment the admin attributes by hand to a bank row. Amount and date are
 *  taken from the bank row, never from the form. */
export async function createPaymentFromBankRow(data: addPaymentByBankIdData) {
  // `date` is deliberately not read out of the payload: the payment is dated
  // from the bank row itself inside the transaction below.
  const {
    amount,
    personId,
    shopId,
    description,
    proprietor,
    type,
    bankTransactionId,
  } = parseOrThrow(addPaymentByBankIdSchema, data);

  const { user, shop } = await loadPersonAndShop(
    personId,
    shopId,
    proprietor
  );

  if (amount <= 0) {
    throw new Error(errorMSG.invalidAmount);
  }

  if (bankTransactionId === "") {
    throw new Error(errorMSG.invalidBankId);
  }

  const existPayment = await db.payment.findFirst({
    where: { bankTransactionId },
  });

  if (existPayment) {
    throw new Error(errorMSG.txAlreadyExist);
  }

  await db.$transaction(async (prisma) => {
    // The form disables the amount and date inputs, but that is cosmetic: the
    // action is reachable directly. The bank row is the only trustworthy source
    // for how much money actually moved, so reconcile against it here.
    const bankTransaction = await prisma.bankTransaction.findUnique({
      where: { id: bankTransactionId },
    });

    if (!bankTransaction) {
      throw new Error(errorMSG.invalidBankId);
    }

    // BankTransaction.amount is BigInt, Payment.amount is Int — cross that
    // boundary loudly instead of silently truncating. See utils/bankAmount.ts.
    const bankAmount = toInt4Amount(bankTransaction.amount, "مبلغ پرداخت");

    if (bankAmount !== amount) {
      throw new Error(errorMSG.invalidAmount);
    }

    const payment = await prisma.payment.create({
      data: {
        // Server-side values, not the client's, for both money and date.
        amount: bankAmount,
        personName: `${user.firstName} ${user.lastName}`,
        plaque: shop.plaque,
        date: bankTransaction.date,
        description,
        proprietor,
        type: type as PaymentType,
        title: paymentTitle(type),
        bankTransactionId,
        shop: { connect: { id: shop.id } },
        person: { connect: { id: user.id } },
      },
    });

    // Claim after creating, inside the same transaction: a losing claim throws
    // and rolls the payment back. This is also the only check that catches a
    // row already consumed as a Charge or a Cost.
    await claimBankTransaction(prisma, {
      bankTransactionId,
      referenceId: payment.id,
      referenceType: "PAYMENT",
      category: unitPaymentCategory(shop.type, proprietor),
    });
  });

  return {
    message: successMSG.paymentCreated,
  };
}

/**
 * The checks every automatic card registration starts with: the row exists,
 * is not registered, names both cards and carries a positive amount. Returns
 * the row, or the failure to show.
 *
 * These are fast, friendly pre-checks only. The authoritative check is the
 * conditional claim inside the registration's transaction — a read here cannot
 * be trusted, because another request can register the row in between.
 */
async function loadUnregisteredCardRow(
  id: string
): Promise<BankTransaction | BankRowRegistrationResult> {
  if (!id || typeof id !== "string") {
    return { success: false, message: "شناسه تراکنش نامعتبر است." };
  }

  const bankTransaction = await db.bankTransaction.findUnique({
    where: { id },
  });

  if (!bankTransaction) {
    return { success: false, message: "تراکنش یافت نشد" };
  }

  if (bankTransaction.registered) {
    return { success: false, message: "تراکنش قبلا ثبت شده" };
  }

  if (!bankTransaction.recieverAccount || !bankTransaction.senderAccount) {
    return { success: false, message: "اطلاعات کارت بانکی یافت نشد" };
  }

  if (bankTransaction.amount <= 0) {
    return { success: false, message: "مبلغ نامتعبر" };
  }

  return bankTransaction;
}

const isFailure = (
  value: BankTransaction | BankRowRegistrationResult
): value is BankRowRegistrationResult => "success" in value;

/**
 * The shop whose card received the money, the bucket that card stands for
 * (the yearly card is مالکانه — rent on a rented-out unit), and the person to
 * attribute it to: whoever occupied the shop on the transaction date, so the
 * money lands on the same person the charge for those days did.
 */
async function resolveReceivingShop(
  tx: Prisma.TransactionClient,
  bankTransaction: BankTransaction
) {
  // Already checked by loadUnregisteredCardRow; repeated for the type only.
  const card = bankTransaction.recieverAccount;
  if (!card) {
    throw new Error("اطلاعات کارت بانکی یافت نشد");
  }

  const shop = await tx.shop.findFirst({
    where: {
      OR: [{ bankCardMonthly: card }, { bankCardYearly: card }],
    },
    select: {
      id: true,
      plaque: true,
      type: true,
      ownerName: true,
      ownerId: true,
      renterName: true,
      renterId: true,
      bankCardYearly: true,
    },
  });

  if (!shop) {
    throw new Error("واحد پیدا نشد");
  }

  const isProprietor = shop.bankCardYearly === card;

  const { personId, personName } = await resolveShopPersonAtDate(
    tx,
    shop,
    bankTransaction.date,
    isProprietor
  );

  return { shop, isProprietor, personId, personName };
}

/**
 * The failure to show for a registration that threw. Surfaces the real reason
 * — "تراکنش قبلا ثبت شده است", "واحد پیدا نشد", or the overflow diagnostic
 * from utils/bankAmount.ts. Collapsing every failure into one opaque sentence
 * hid exactly the messages the operator needs. Every throw on these paths
 * carries a Persian, user-facing message.
 */
function registrationFailure(
  logTag: string,
  id: string,
  error: unknown
): BankRowRegistrationResult {
  console.error(`[${logTag}] Failed:`, {
    error: error instanceof Error && error.message,
    transactionId: id,
  });
  return {
    success: false,
    message: error instanceof Error ? error.message : "ثبت اطلاعات ناموفق بود",
    errorCode: "PROCESSING_ERROR",
  };
}

/** A card-to-card transfer into a shop's card, registered as a payment. */
export async function registerCardTransfer(
  id: string
): Promise<CardPaymentResult> {
  const bankTransaction = await loadUnregisteredCardRow(id);
  if (isFailure(bankTransaction)) return bankTransaction;

  const paymentCheck = await db.payment.findFirst({
    where: { bankTransactionId: bankTransaction.id },
  });

  if (paymentCheck) {
    return {
      success: false,
      message: "تراکنش قبلا ثبت شده است",
    };
  }

  try {
    const result = await db.$transaction(async (prisma) => {
      const { shop, isProprietor, personId, personName } =
        await resolveReceivingShop(prisma, bankTransaction);

      const payment = await prisma.payment.create({
        data: {
          // Payment.amount is still Int while BankTransaction.amount is BigInt.
          // Convert explicitly so an oversized transfer fails loudly here
          // instead of vanishing the way the import used to.
          amount: toInt4Amount(bankTransaction.amount, "مبلغ پرداخت"),
          date: bankTransaction.date,
          plaque: shop.plaque,
          description: bankTransaction.description,
          personName,
          personId,
          proprietor: isProprietor,
          shopId: shop.id,
          title: "ثبت شارژ سیتمی",
          type: "BANK_TRANSFER",
          bankTransactionId: bankTransaction.id,
        },
      });

      // Claim after creating, inside the same transaction: a losing claim
      // throws and rolls the payment back, so a double submit can never credit
      // the shop twice for one bank row.
      await claimBankTransaction(prisma, {
        bankTransactionId: id,
        referenceId: payment.id,
        referenceType: "PAYMENT",
        category: unitPaymentCategory(shop.type, isProprietor),
      });

      return payment;
    });

    return {
      success: true,
      message: "ردیف با موفقیت ثبت شد",
      paymentId: result.id,
    };
  } catch (error) {
    return registrationFailure("Payment", id, error);
  }
}

/** A transfer that bounced back out of a shop's card, charged back to the
 *  person who was credited for it. */
export async function registerBouncedTransfer(
  id: string
): Promise<BouncedTransferResult> {
  const bankTransaction = await loadUnregisteredCardRow(id);
  if (isFailure(bankTransaction)) return bankTransaction;

  const chargeCheck = await db.charge.findFirst({
    where: { bankTransactionId: bankTransaction.id },
  });

  if (chargeCheck) {
    return {
      success: false,
      message: "تراکنش قبلا ثبت شده است",
    };
  }

  try {
    const result = await db.$transaction(async (prisma) => {
      // A returned transaction must be charged back to the person who was
      // credited for it — i.e. the occupant on the transaction date.
      const { shop, isProprietor, personId, personName } =
        await resolveReceivingShop(prisma, bankTransaction);

      const operation = await prisma.operation.create({
        data: {
          title: `ثبت برگشتی برای واحد ${shop.plaque}`,
          date: new Date(),
        },
      });

      const charge = await prisma.charge.create({
        data: {
          // Charge.amount is still Int while BankTransaction.amount is BigInt.
          // Convert explicitly so an oversized return fails loudly.
          amount: toInt4Amount(bankTransaction.amount, "مبلغ برگشتی"),
          date: bankTransaction.date,
          plaque: shop.plaque,
          description: bankTransaction.description,
          personName,
          personId,
          proprietor: isProprietor,
          shopId: shop.id,
          title: "ثبت برگشت از حساب بانکی",
          daysCount: 0,
          operationId: operation.id,
          operationName: operation.title,
          bankTransactionId: bankTransaction.id,
        },
      });

      // Claim after creating, inside the same transaction: a losing claim
      // throws and rolls the charge (and its operation) back, so one returned
      // transfer can never be charged back twice.
      await claimBankTransaction(prisma, {
        bankTransactionId: id,
        referenceId: charge.id,
        // NOTE: referenceId points at a Charge record, but the ReferenceType
        // enum has no "CHARGE" value — "PAYMENT" is the closest available option.
        // If a CHARGE enum value is added in the future, update this field.
        referenceType: "PAYMENT",
        category: unitPaymentCategory(shop.type, isProprietor),
      });

      return charge;
    });

    return {
      success: true,
      message: "ردیف برگشتی با موفقیت ثبت شد",
      chargeId: result.id,
    };
  } catch (error) {
    return registrationFailure("Charge", id, error);
  }
}
