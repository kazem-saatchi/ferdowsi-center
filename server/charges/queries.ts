// Charge reads. Called by the actions in app/api/actions/charge, which add the
// session and role check.

import { db } from "@/lib/db";
import { GetChargeByPersonData, GetChargeByShopData } from "@/schema/chargeSchema";
import {
  LedgerListOptions,
  LedgerPage,
  ledgerDateCondition,
  ledgerSearchConditions,
  sanitizePaging,
} from "@/utils/ledgerListQuery";
import { successMSG } from "@/utils/messages";
import { Charge, Prisma } from "@prisma/client";

export interface FindChargesResponse {
  success: boolean;
  message: string;
  charges?: Charge[];
}

export async function findAllCharges(): Promise<FindChargesResponse> {
  const charges = await db.charge.findMany({
    orderBy: [{ date: "desc" }, { plaque: "asc" }],
  });

  return { success: true, message: successMSG.chargesFound, charges };
}

export async function findChargesByPerson(
  data: GetChargeByPersonData
): Promise<FindChargesResponse> {
  const charges = await db.charge.findMany({
    where: { personId: data.personId },
    orderBy: [{ plaque: "asc" }, { date: "desc" }],
  });

  return { success: true, message: successMSG.chargesFound, charges };
}

export async function findChargesByShop(
  data: GetChargeByShopData
): Promise<FindChargesResponse> {
  const charges = await db.charge.findMany({
    where: { shopId: data.shopId },
    orderBy: [{ date: "desc" }],
  });

  return { success: true, message: successMSG.chargesFound, charges };
}

/** One page of the all-charges list, newest month first and by plaque within
 *  a month, with the total of every matching charge. */
export async function findChargesPage(
  options: LedgerListOptions
): Promise<LedgerPage<Charge>> {
  const { page, limit, skip } = sanitizePaging(options.page, options.limit);

  const where: Prisma.ChargeWhereInput = {
    AND: ledgerSearchConditions(options.search),
    date: ledgerDateCondition(options.from, options.to),
  };

  const [rows, totalCount, sum] = await db.$transaction([
    db.charge.findMany({
      where,
      orderBy: [{ date: "desc" }, { plaque: "asc" }, { id: "asc" }],
      skip,
      take: limit,
    }),
    db.charge.count({ where }),
    db.charge.aggregate({ where, _sum: { amount: true } }),
  ]);

  return {
    rows,
    totalCount,
    totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    currentPage: page,
    totalAmount: sum._sum.amount ?? 0,
  };
}
