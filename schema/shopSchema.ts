import { z } from "zod";
import { ShopType } from "@prisma/client";

const ShopTypeValues = Object.values(ShopType) as [string, ...string[]];

/** Any UUID-shaped id. Not `z.uuid()`: since Zod 4 that also checks the
 *  version digits, and would refuse an id the database already holds. */
const anyUuid = (message: string) => z.guid({ error: message });

//--------------------------------------------------------------------------------------
export const addShopSchema = z.object({
  plaque: z.number(),
  area: z
    .number()
    .min(1, { message: "مساحت باید یک عدد مثبت بالاتر از صفر باشد." }),
  floor: z.number().int({ message: "طبقه باید یک عدد باشد" }),
  type: z.enum(ShopTypeValues),
  ownerId: anyUuid("Owner ID must be a valid UUID."),
  renterId: anyUuid("Renter ID must be a valid UUID.").nullable(),
  bankCardMonthly: z.string(),
  bankCardYearly: z.string(),
  rentAmount: z
    .number()
    .min(0, { message: "مبلغ اجاره باید یک عدد مثبت باشد." })
    .optional(),
  chargeAmount: z
    .number()
    .min(0, { message: "مبلغ شارژ باید یک عدد مثبت باشد." })
    .optional(),
  rentDate: z.iso.datetime().optional(),
});

export type AddShopData = z.infer<typeof addShopSchema>;
//--------------------------------------------------------------------------------------
export const updateShopInfoSchema = addShopSchema
  .omit({
    ownerId: true,
    renterId: true,
  })
  .extend({ id: z.string() });

export type UpdateShopInfoData = z.infer<typeof updateShopInfoSchema>;
//--------------------------------------------------------------------------------------
export const shopHistoryTypeEnum = z.enum([
  "Ownership",
  "ActiveByOwner",
  "ActiveByRenter",
  "InActive",
]);

//--------------------------------------------------------------------------------------
export const updateShopOwner = z.object({
  shopId: z.string(),
  ownerId: z.string(),
  startDate: z.iso.datetime(),
});

export type UpdateShopOwnerData = z.infer<typeof updateShopOwner>;
//--------------------------------------------------------------------------------------
export const updateShopRenter = z.object({
  shopId: z.string(),
  renterId: z.string(),
  startDate: z.iso.datetime(),
});

export type UpdateShopRenterData = z.infer<typeof updateShopRenter>;
//--------------------------------------------------------------------------------------
export const endShopRenter = z.object({
  shopId: z.string(),
  renterId: z.string(),
  endDate: z.iso.datetime(),
});

export type EndShopRenterData = z.infer<typeof endShopRenter>;
//--------------------------------------------------------------------------------------
export const updateShopStatusSchema = z.object({
  shopId: z.string(),
  newStatus: z.enum(["ACTIVATE", "INACTIVATE"]),
  date: z.iso.datetime(),
});

export type UpdateShopStatusData = z.infer<typeof updateShopStatusSchema>;
//--------------------------------------------------------------------------------------
