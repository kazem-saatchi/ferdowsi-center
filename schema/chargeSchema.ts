import { z } from "zod";
import { INT4_MAX } from "@/utils/bankAmount";
import { errorMSG } from "@/utils/messages";

/** A charge amount typed by the admin: whole Rials (there is no sub-unit)
 *  that fit Charge.amount, an INT4 column. A fraction or a larger number used
 *  to get past validation and fail at the database with an unclear error. */
export const chargeAmountSchema = z
  .number({ invalid_type_error: errorMSG.invalidAmount })
  .int(errorMSG.invalidAmount)
  .min(-INT4_MAX, errorMSG.invalidAmount)
  .max(INT4_MAX, errorMSG.invalidAmount);

//--------------------------------------------------------------------------------------
export const addChargeByShopSchema = z.object({
  startDate: z.date(),
  endDate: z.date(),
  title: z.string(),
  shopId: z.string(),
});

export type AddChargeByShopData = z.infer<typeof addChargeByShopSchema>;
//--------------------------------------------------------------------------------------
export const addChargeByAmountSchema = z.object({
  date: z.date(),
  amount: chargeAmountSchema,
  title: z.string(),
  shopId: z.string(),
  personId: z.string(),
  proprietor: z.boolean(),
  description: z.string().max(250),
});

export type AddChargeByAmountData = z.infer<typeof addChargeByAmountSchema>;
//--------------------------------------------------------------------------------------
export const addChargeByAmountToShopListSchema = z.object({
  date: z.date(),
  amount: chargeAmountSchema,
  title: z.string(),
  shopIdList: z.array(z.string()),
  proprietor: z.boolean(),
  description: z.string().max(250),
});

export type AddChargeByAmountToShopListData = z.infer<typeof addChargeByAmountToShopListSchema>;
//--------------------------------------------------------------------------------------
export const addChargeAllShopsSchema = z.object({
  startDate: z.date(),
  endDate: z.date(),
  title: z.string().min(1, "ماه انتخاب نشده است"),
});

export type AddChargeAllShopsData = z.infer<typeof addChargeAllShopsSchema>;
//--------------------------------------------------------------------------------------
export const addRentAllKiosksSchema = addChargeAllShopsSchema;
export type AddRentAllKiosksData = z.infer<typeof addRentAllKiosksSchema>;
//--------------------------------------------------------------------------------------
/** A reference's constant or per-metre amount: whole Rials from 0, as the
 *  Int columns store them. A fraction used to pass and fail at the database;
 *  a negative one priced units below nothing. */
const referenceAmountSchema = z
  .number({ invalid_type_error: errorMSG.invalidReferenceAmount })
  .int(errorMSG.invalidReferenceAmount)
  .min(0, errorMSG.invalidReferenceAmount)
  .max(INT4_MAX, errorMSG.invalidReferenceAmount);

export const ShopChargeReferenceSchema = z.object({
  storeConst: referenceAmountSchema,
  storeMetric: referenceAmountSchema,
  officeConst: referenceAmountSchema,
  officeMetric: referenceAmountSchema,
  // Not stored, only applied: a fraction is fine.
  savingPercent: z.number(),
});

export type ShopChargeReferenceData = z.infer<typeof ShopChargeReferenceSchema>;
//--------------------------------------------------------------------------------------
export const ShopAnnualChargeReferenceSchema = z.object({
  storeMetric: referenceAmountSchema,
  officeMetric: referenceAmountSchema,
});

export type ShopAnnualChargeReferenceData = z.infer<
  typeof ShopAnnualChargeReferenceSchema
>;
//--------------------------------------------------------------------------------------
export const getChargeByShopSchema = z.object({
  shopId: z.string(),
});

export type GetChargeByShopData = z.infer<typeof getChargeByShopSchema>;
//--------------------------------------------------------------------------------------
export const getChargeByPersonSchema = z.object({
  personId: z.string(),
});

export type GetChargeByPersonData = z.infer<typeof getChargeByPersonSchema>;
//--------------------------------------------------------------------------------------
export const addAnnualChargeAllShopsSchema = z.object({
  year: z.string(),
  title: z.string(),
  storeMetric: z.number(),
  officeMetric: z.number(),
});

export type AddAnnualChargeAllShopsData = z.infer<
  typeof addAnnualChargeAllShopsSchema
>;
//--------------------------------------------------------------------------------------
