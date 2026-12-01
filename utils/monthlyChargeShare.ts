import type { Charge, Payment } from "@prisma/client";

export interface MonthlyShare {
  /** Owed by whoever rents the shop today. */
  renter: number;
  /** The owner's own charges plus everything left behind by previous renters. */
  owner: number;
  total: number;
}

export interface RentShare {
  /** Rent owed by whoever rents the unit today. */
  renter: number;
  /** Rent left unpaid by everyone who rented the unit before. */
  previousRenters: number;
  total: number;
}

const sumAmounts = (rows: Array<{ amount: number }>) =>
  rows.reduce((total, row) => total + (row.amount || 0), 0);

/** Balance of one side of the ledger (monthly or proprietor), split into the
 *  current renter's part and everyone else's. */
function splitByCurrentRenter(
  charges: Charge[],
  payments: Payment[],
  proprietor: boolean,
  renterId?: string | null
): { renter: number; others: number; total: number } {
  const sideCharges = charges.filter((charge) => charge.proprietor === proprietor);
  const sidePayments = payments.filter(
    (payment) => payment.proprietor === proprietor
  );

  const total = sumAmounts(sideCharges) - sumAmounts(sidePayments);

  if (!renterId) {
    return { renter: 0, others: total, total };
  }

  const renter =
    sumAmounts(sideCharges.filter((charge) => charge.personId === renterId)) -
    sumAmounts(sidePayments.filter((payment) => payment.personId === renterId));

  return { renter, others: total - renter, total };
}

/** Splits the monthly (non-proprietor) balance between the current renter and
 *  the owner. Anything booked to someone other than the current renter — the
 *  owner or a previous renter — falls to the owner, because unpaid charges
 *  follow the shop rather than the person who ran up the debt. */
export function calculateMonthlyShare(
  charges: Charge[],
  payments: Payment[],
  renterId?: string | null
): MonthlyShare {
  const { renter, others, total } = splitByCurrentRenter(
    charges,
    payments,
    false,
    renterId
  );
  return { renter, owner: others, total };
}

/** Splits the rent balance of a unit the management rents out (kiosk, parking,
 *  board), where the proprietor rows are rent rather than مالکانه.
 *
 *  Unlike the monthly charge, a previous renter's unpaid rent is NOT moved onto
 *  the owner: the owner of these units is the management itself, so it would
 *  only mean the complex owing rent to itself. It stays with the previous
 *  renters and is shown apart from the current renter's share. */
export function calculateRentShare(
  charges: Charge[],
  payments: Payment[],
  renterId?: string | null
): RentShare {
  const { renter, others, total } = splitByCurrentRenter(
    charges,
    payments,
    true,
    renterId
  );
  return { renter, previousRenters: others, total };
}
