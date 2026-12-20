import { PaymentType as PrismaPaymentType } from "@prisma/client";
import { z } from "zod";
import { INT4_MAX } from "@/utils/bankAmount";
import { errorMSG } from "@/utils/messages";

export const PaymentTypeValue = Object.values(PrismaPaymentType) as [
  string,
  ...string[]
];

/** Payment.amount is INT4: refuse anything past it here with a readable
 *  message, rather than let the insert fail with a database error. */
export const paymentAmountSchema = z
  .number({ invalid_type_error: errorMSG.invalidAmount })
  .int(errorMSG.invalidAmount)
  .positive(errorMSG.invalidAmount)
  .max(INT4_MAX, errorMSG.invalidAmount);

//--------------------------------------------------------------------------------------
export const addPaymentByInfoSchema = z.object({
  shopId: z.string(),
  personId: z.string(),
  date: z.date(),
  amount: paymentAmountSchema,
  description: z.string(),
  proprietor: z.boolean(),
  receiptImageUrl: z.string(),
  type: z.enum(PaymentTypeValue),
});

export type AddPaymentByInfoData = z.infer<typeof addPaymentByInfoSchema>;
export type PaymentType = z.infer<typeof addPaymentByInfoSchema>["type"];
//--------------------------------------------------------------------------------------
export const addPaymentByBankIdSchema = addPaymentByInfoSchema
  .extend({
    bankTransactionId: z.string(),
  })
  .omit({
    receiptImageUrl: true,
  });

export type addPaymentByBankIdData = z.infer<typeof addPaymentByBankIdSchema>;
//--------------------------------------------------------------------------------------
