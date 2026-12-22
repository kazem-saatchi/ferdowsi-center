import { z } from "zod";
import { db } from "@/lib/db";
import { errorMSG } from "@/utils/messages";
import { HistoryType, ShopHistory } from "@prisma/client";
import { isRentableShopType } from "@/utils/shopType";
import {
  addBillingDays,
  billingWindowDays,
  billingWindowEndExclusive,
  toBillingDay,
} from "./proration";


const getHistoriesSchema = z.object({
  startDate: z.date(),
  endDate: z.date(),
  /** Restrict to a single shop. Omit to fetch every shop's histories. */
  shopId: z.string().optional(),
});

export type getHistoriesResponse = {
  success: boolean;
  message: string;
  data?: ShopHistory[];
  totalDays?: number;
};

type getHistoriesData = z.infer<typeof getHistoriesSchema>;

/**
 * Whether a history span should be billed rent by addRentAllKiosks.
 *
 * Rent is owed by whoever occupies the unit, and these units belong to the
 * building management — so an unoccupied span would bill the landlord for their
 * own empty unit. getRelatedHistories returns InActive (vacant) and
 * ActiveByOwner (management holding it) spans alongside ActiveByRenter, and on
 * these units the personId of the first two IS the management person. Only
 * ActiveByRenter has someone who owes the rent.
 */
export function isRentBillableHistory(
  history: Pick<ShopHistory, "shopType" | "type">
): boolean {
  return (
    isRentableShopType(history.shopType) &&
    history.type === HistoryType.ActiveByRenter
  );
}

export async function getRelatedHistories(
  data: getHistoriesData
): Promise<getHistoriesResponse> {
  const validation = getHistoriesSchema.safeParse(data);

  if (!validation.success) {
    return {
      success: false,
      message: validation.error.issues.map((err) => err.message).join(", "),
    };
  }

  const { startDate, endDate, shopId } = validation.data;

  if (endDate <= startDate) {
    return {
      success: false,
      message: errorMSG.invalidDateRange,
    };
  }

  // Spans carry whatever time of day they were picked at, so compare against
  // whole Tehran days with a day of slack on each side. A raw `lte: endDate`
  // dropped a span starting on the window's last day: the month picker's end
  // is Tehran midnight, and a handover picked that evening is later than it.
  // The proration helpers clip every span to the window, so fetching one too
  // many is harmless.
  const billingWindow = { startDate, endDate };
  const relevantHistories = await db.shopHistory.findMany({
    where: {
      ...(shopId ? { shopId } : {}),
      type: { in: ["ActiveByOwner", "ActiveByRenter", "InActive"] }, // Exclude "Ownership"
      startDate: { lt: addBillingDays(billingWindowEndExclusive(billingWindow), 1) },
      OR: [
        { endDate: null }, // Include ongoing periods
        { endDate: { gte: addBillingDays(toBillingDay(startDate), -1) } }, // Include overlapping periods
      ],
    },
    orderBy: { startDate: "asc" },
  });

  const totalDays = billingWindowDays(billingWindow);

  return {
    success: true,
    message: "تاریخچه‌ها دریافت شد.",
    data: relevantHistories,
    totalDays,
  };
}
