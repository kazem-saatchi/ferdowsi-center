// Who owns and who occupies a unit, and from when: changing the owner, renting
// it out, ending a rental, and taking it in or out of use. Each change closes
// the open ShopHistory period and opens the next one. Called by the actions in
// app/api/actions/shop, which add the session and role check.

import { db } from "@/lib/db";
import {
  endShopRenter,
  EndShopRenterData,
  updateShopOwner,
  UpdateShopOwnerData,
  updateShopRenter,
  UpdateShopRenterData,
  updateShopStatusSchema,
  UpdateShopStatusData,
} from "@/schema/shopSchema";
import {
  addBillingDays,
  billingDayOf,
  toBillingDay,
} from "@/server/charges/proration";
import { parseOrThrow } from "@/server/validation";
import { errorMSG, successMSG } from "@/utils/messages";
import { HistoryType } from "@prisma/client";
import { closeHistory, openHistory } from "./history";

const fullName = (person: { firstName: string; lastName: string }) =>
  `${person.firstName} ${person.lastName}`;

/** The unit's open period of one of `types`, if any. */
const findOpenHistory = (shopId: string, types: HistoryType | HistoryType[]) =>
  db.shopHistory.findFirst({
    where: {
      shopId,
      type: Array.isArray(types) ? { in: types } : types,
      endDate: null,
    },
  });

/**
 * Refuses a change dated on or before the start of `period`, which the change
 * closes at `date`. Every period must keep at least one day: one with none sits
 * on both its neighbours' boundary, and a later edit there can pick it instead
 * of the real neighbour. Compared by Tehran calendar day, the way billing
 * counts days.
 */
function assertKeepsADay(period: { startDate: Date }, date: Date) {
  if (billingDayOf(date) <= billingDayOf(new Date(period.startDate))) {
    throw new Error(errorMSG.invalidEndDate);
  }
}

//------------------------------------------------------------------------------

export async function changeShopOwner(
  data: UpdateShopOwnerData
): Promise<{ ownerName: string; message: string }> {
  const input = parseOrThrow(updateShopOwner, data);

  const newOwner = await db.person.findUnique({
    where: { id: input.ownerId },
    select: { id: true, firstName: true, lastName: true },
  });
  if (!newOwner) {
    throw new Error(errorMSG.userNotFound);
  }

  const ownerName = fullName(newOwner);

  const currentOwnershipHistory = await findOpenHistory(input.shopId, "Ownership");
  if (!currentOwnershipHistory) {
    throw new Error(errorMSG.noActiveOwnership);
  }

  // The occupancy period open now. An inactive unit's owner can change too:
  // leaving InActive out of this search used to refuse it with "no active
  // ownership".
  const activeHistory = await findOpenHistory(input.shopId, [
    "ActiveByOwner",
    "ActiveByRenter",
    "InActive",
  ]);
  if (!activeHistory) {
    throw new Error(errorMSG.noActiveOwnership);
  }

  const newStartDate = new Date(input.startDate);
  assertKeepsADay(currentOwnershipHistory, newStartDate);

  // An owner-occupied or inactive period is closed at newStartDate below, so
  // it must have started by then — the same guard the renter change has. A
  // rental is left alone and needs none. Without it, an owner change dated
  // before a renter left closed the owner's period before it began.
  if (activeHistory.type !== "ActiveByRenter") {
    assertKeepsADay(activeHistory, newStartDate);
  }

  await db.$transaction(async (prisma) => {
    const updatedShop = await prisma.shop.update({
      where: { id: input.shopId },
      data: { ownerId: newOwner.id, ownerName },
    });

    const owner = { id: newOwner.id, name: ownerName };

    await closeHistory(prisma, currentOwnershipHistory.id, newStartDate, {
      deactivate: true,
    });
    await openHistory(prisma, updatedShop, owner, "Ownership", newStartDate);

    // An owner-occupied unit is now occupied by the new owner, and an
    // inactive one is held inactive by the new owner (InActive periods carry
    // the owner, as taking a unit out of use writes them). A rented one keeps
    // its renter.
    if (activeHistory.type === "ActiveByOwner") {
      await closeHistory(prisma, activeHistory.id, newStartDate, {
        deactivate: false,
      });
      await openHistory(prisma, updatedShop, owner, "ActiveByOwner", newStartDate);
    } else if (activeHistory.type === "InActive") {
      await closeHistory(prisma, activeHistory.id, newStartDate, {
        deactivate: true,
      });
      await openHistory(prisma, updatedShop, owner, "InActive", newStartDate, {
        isActive: false,
      });
    }
  });

  return { message: successMSG.shopUpdated, ownerName };
}

//------------------------------------------------------------------------------

export interface RenterChargeWarning {
  operationName: string;
  personName: string;
  amount: number;
  daysCount: number;
}

export interface ChangeShopRenterResponse {
  renterName: string | null; // Allow null if renter is being cleared
  message: string;
  /**
   * Monthly charges that were already generated for periods the new renter is
   * being backdated into. They stay on the person they were billed to — the
   * admin has to decide whether to re-split them (history date edit) and move
   * the matching payments.
   */
  chargeWarnings: RenterChargeWarning[];
}

export async function changeShopRenter(
  data: UpdateShopRenterData
): Promise<ChangeShopRenterResponse> {
  const { shopId, renterId, startDate } = parseOrThrow(updateShopRenter, data);

  const newRenter = renterId
    ? await db.person.findUnique({
        where: { id: renterId },
        select: { id: true, firstName: true, lastName: true },
      })
    : null;

  if (renterId && !newRenter) {
    throw new Error(errorMSG.userNotFound);
  }

  const renterName = newRenter ? fullName(newRenter) : null;
  const newStartDate = new Date(startDate);

  // An inactive unit has no occupancy period to close, so renting it out would
  // leave its InActive period open beside the new rental — inactive and rented
  // at once — and the unit flagged inactive. It has to be activated first.
  if (await findOpenHistory(shopId, "InActive")) {
    throw new Error(errorMSG.shopInactiveCannotRent);
  }

  const currentRentalHistory = await findOpenHistory(shopId, "ActiveByRenter");
  if (currentRentalHistory) {
    assertKeepsADay(currentRentalHistory, newStartDate);
  }

  // The open owner period is closed at newStartDate below. Backdating past its
  // own start would give it a negative length, which then breaks every
  // day-based charge split built on top of it.
  const currentOwnerHistory = await findOpenHistory(shopId, "ActiveByOwner");
  if (currentOwnerHistory) {
    assertKeepsADay(currentOwnerHistory, newStartDate);
  }

  // Monthly charges already generated for days the new renter now covers.
  // These are NOT re-attributed here (that only happens on an explicit history
  // date edit, which shows a full preview first) — we just report them.
  //
  // A charge covers `daysCount` days from its date, so one that began before
  // the new renter's start can still run past it: billed 1 Tir for the month,
  // with a renter from 15 Tir, half of it is now the renter's. Those are
  // reported too, not only charges dated on or after the start.
  const startDay = billingDayOf(newStartDate);
  const monthlyCharges = await db.charge.findMany({
    where: {
      shopId,
      proprietor: false,
      forRent: false,
      OR: [
        { date: { gte: newStartDate } },
        { date: { lt: newStartDate }, daysCount: { gt: 0 } },
      ],
    },
    select: {
      date: true,
      operationName: true,
      personName: true,
      amount: true,
      daysCount: true,
    },
    orderBy: { date: "asc" },
  });
  const chargeWarnings: RenterChargeWarning[] = monthlyCharges
    .filter(
      (charge) =>
        charge.date >= newStartDate ||
        addBillingDays(toBillingDay(charge.date), charge.daysCount).getTime() >
          startDay
    )
    .map(({ operationName, personName, amount, daysCount }) => ({
      operationName,
      personName,
      amount,
      daysCount,
    }));

  await db.$transaction(async (prisma) => {
    const updatedShop = await prisma.shop.update({
      where: { id: shopId },
      data: { renterId: newRenter?.id || null, renterName },
    });

    if (currentRentalHistory) {
      await closeHistory(prisma, currentRentalHistory.id, newStartDate, {
        deactivate: true,
      });
    }

    if (currentOwnerHistory) {
      await closeHistory(prisma, currentOwnerHistory.id, newStartDate, {
        deactivate: true,
      });
    }

    if (newRenter && renterName) {
      await openHistory(
        prisma,
        updatedShop,
        { id: newRenter.id, name: renterName },
        "ActiveByRenter",
        newStartDate
      );
    }
  });

  return { message: successMSG.shopUpdated, renterName, chargeWarnings };
}

//------------------------------------------------------------------------------

export async function endShopRental(
  data: EndShopRenterData
): Promise<{ message: string; shopId: string; renterStatus: string }> {
  const input = parseOrThrow(endShopRenter, data);

  const shop = await db.shop.findUnique({
    where: { id: input.shopId },
    select: { id: true, plaque: true, ownerId: true, ownerName: true, type: true },
  });

  if (!shop) {
    throw new Error(errorMSG.shopNotFound);
  }

  if (!shop.ownerId) {
    throw new Error(errorMSG.ownerNotFound);
  }

  const currentRentalHistory = await findOpenHistory(input.shopId, "ActiveByRenter");
  if (!currentRentalHistory) {
    throw new Error(errorMSG.noActiveRental);
  }

  const endDate = new Date(input.endDate);
  assertKeepsADay(currentRentalHistory, endDate);

  await db.$transaction(async (prisma) => {
    await prisma.shop.update({
      where: { id: shop.id },
      data: { renterId: null, renterName: null },
    });

    await closeHistory(prisma, currentRentalHistory.id, endDate, {
      deactivate: true,
    });

    // The owner has the unit back from the day the rental ends.
    await openHistory(
      prisma,
      shop,
      { id: shop.ownerId, name: shop.ownerName },
      "ActiveByOwner",
      endDate
    );
  });

  return {
    message: successMSG.shopUpdated,
    shopId: shop.id,
    renterStatus: "Removed",
  };
}

//------------------------------------------------------------------------------

export async function changeShopStatus(
  data: UpdateShopStatusData
): Promise<{ message: string }> {
  const { shopId, newStatus, date } = parseOrThrow(updateShopStatusSchema, data);
  const newStartDate = new Date(date);

  const shop = await db.shop.findUnique({
    where: { id: shopId },
    select: {
      id: true,
      plaque: true,
      ownerId: true,
      ownerName: true,
      renterId: true,
      isActive: true,
      type: true,
    },
  });

  if (!shop) {
    throw new Error(errorMSG.shopNotFound);
  }

  const isActivating = newStatus === "ACTIVATE";
  const currentType: HistoryType = isActivating
    ? "InActive"
    : shop.renterId
      ? "ActiveByRenter"
      : "ActiveByOwner";
  const newType: HistoryType = isActivating ? "ActiveByOwner" : "InActive";

  const currentStatusHistory = await findOpenHistory(shopId, currentType);
  if (!currentStatusHistory) {
    throw new Error(errorMSG.incorrectStatus);
  }

  assertKeepsADay(currentStatusHistory, newStartDate);

  await db.$transaction(async (prisma) => {
    await prisma.shop.update({
      where: { id: shopId },
      data: {
        isActive: isActivating,
        renterId: null, // Clear renter on inactivation
        renterName: null,
      },
    });

    await closeHistory(prisma, currentStatusHistory.id, newStartDate, {
      deactivate: true,
    });

    // Always the owner's: a unit coming back into use is owner-occupied
    // until rented again.
    await openHistory(
      prisma,
      shop,
      { id: shop.ownerId, name: shop.ownerName },
      newType,
      newStartDate,
      { isActive: isActivating }
    );
  });

  return { message: successMSG.shopUpdated };
}
