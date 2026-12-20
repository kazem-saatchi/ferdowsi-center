import { Charge, HistoryType, Prisma, ShopHistory } from "@prisma/client";
import { isRentBillableHistory } from "./histories";
import {
  BillingWindow,
  addBillingDays,
  allocateByDays,
  segmentWindowBySpans,
  toBillingDay,
} from "./proration";

/**
 * Recalculation of a shop's charges after an ownership/rental period date has
 * been edited. Two ledgers are re-split, each by the spans its generator bills:
 *
 *  - monthly service charges (proprietor:false, forRent:false), billed to every
 *    owner, renter and vacant span — recomputeShopMonthlyCharges;
 *  - rent (proprietor:true, forRent:true) of kiosks, parking, boards and
 *    storage, billed to renter spans only — recomputeShopRentCharges.
 *
 * Strategy (per the feature design):
 *  - Work per shop, grouped by the `operationId` that generated the charges.
 *  - Reconstruct each period's window from the existing charge rows (see each
 *    ledger for how), never from ShopChargeReference, which may have changed
 *    since the charge was generated.
 *  - Re-split at the rate the shop was actually billed for that window: the
 *    old days and amount set the per-day rate. A monthly charge covers the
 *    whole window, so its total stays constant and only moves between people.
 *    Rent covers renter days only, so moving a move-in or move-out date
 *    changes how many days are billed, and the total with it.
 *  - The split itself is delegated to the shared proration helpers in
 *    ./proration, which own the half-open span convention and the whole-Rial
 *    rounding, so the re-split and the original generators can never disagree.
 *
 * Payments are deliberately NOT touched: a payment stays attributed to whoever
 * it was recorded against. Because charges move and payments do not, a re-split
 * can leave money parked on a person who no longer carries the charge for that
 * window (an artificial credit on one side, an artificial debt on the other).
 * We therefore report, per person and per window, how much they have already
 * paid into it, and flag the ones that need the payment side corrected by hand
 * (see updatePaymentUser). The caller — previewHistoryDateChange — surfaces
 * this before the admin commits.
 */

const MONTHLY_SPAN_TYPES: HistoryType[] = [
  HistoryType.ActiveByOwner,
  HistoryType.ActiveByRenter,
  HistoryType.InActive,
];

/** Which charges a diff is about. */
export type ChargeLedger = "monthly" | "rent";

const LEDGER_FLAGS: Record<ChargeLedger, { proprietor: boolean; forRent: boolean }> = {
  monthly: { proprietor: false, forRent: false },
  rent: { proprietor: true, forRent: true },
};

export interface ChargeDiffPerson {
  personId: string;
  personName: string;
  oldDays: number;
  oldAmount: number;
  newDays: number;
  newAmount: number;
  /**
   * Payments of the same ledger already recorded against this person inside
   * this window (monthly: non-proprietor payments; rent: proprietor payments).
   * Payments are never moved automatically.
   */
  paidInWindow: number;
  /**
   * True when this person loses charge amount in this window while money is
   * already parked on them for it — the payment must be reassigned manually,
   * otherwise they keep a phantom credit and the other party a phantom debt.
   */
  needsPaymentReview: boolean;
}

export interface OperationChargeDiff {
  ledger: ChargeLedger;
  operationId: string;
  operationName: string;
  /** ISO date of the first day covered by the window */
  windowStart: string;
  /** ISO date of the last day covered by the window (inclusive) */
  windowEnd: string;
  perPerson: ChargeDiffPerson[];
  /** True when any person in this window has `needsPaymentReview`. */
  hasPaymentConflict: boolean;
  /**
   * True when the updated history spans leave NOBODY to bill in this window
   * (for rent: no renter), so the re-split has no one to bill.
   *
   * In that case the existing charge rows are deliberately LEFT IN PLACE and
   * nothing is written, even when `apply` is true: deleting a month's charges
   * with no replacement silently erases already-billed revenue from every
   * balance report. `perPerson` still reports the proposed split (all zeros) so
   * the admin can see what was found — but it was NOT applied.
   *
   * The caller must surface this rather than treat it as an ordinary
   * recalculation: a window that reaches the admin with this flag needs a
   * deliberate decision (fix the dates, or delete the charge explicitly).
   */
  noOccupantInWindow: boolean;
}

/**
 * A rent run that billed other units but not this one, in which the updated
 * spans now give this unit a renter. Nothing is written for it: the unit has
 * no rate of its own in that run, so the admin must add the rent by hand.
 */
export interface UnbilledRentWindow {
  operationId: string;
  operationName: string;
  windowStart: string;
  windowEnd: string;
  personName: string;
  days: number;
}

export interface ShopChargeRecalc {
  diffs: OperationChargeDiff[];
  unbilledRent: UnbilledRentWindow[];
}

interface RecalcOptions {
  apply: boolean;
  shouldApply?: (diff: OperationChargeDiff) => boolean;
}

/** The days a history edit moved from one occupant to another: between the
 *  boundary's old and new date, in either order. */
export interface ChangedDays {
  from: Date;
  to: Date;
}

interface RentRecalcOptions extends RecalcOptions {
  /**
   * Limit the rent re-split to the runs whose window contains a day the edit
   * moved; null means the edit moved no occupancy, so no rent run is touched.
   * Omitted, every run of the unit is checked.
   *
   * Rent rows and renter spans already disagree on some units (rent billed
   * after a tenancy ended, months never billed), so checking every run would
   * report — and rewrite — months the edit never touched.
   */
  changedDays?: ChangedDays | null;
}

type SpanLike = Pick<
  ShopHistory,
  "personId" | "personName" | "startDate" | "endDate"
>;

const minDate = (a: Date, b: Date) => (a < b ? a : b);

/**
 * Re-split one operation's rows of one shop over `window`, by `spans`, at the
 * per-day rate those rows were billed. Returns the diff when the split
 * changed, null otherwise, and rewrites the rows when asked to.
 */
async function resplitWindow(
  tx: Prisma.TransactionClient,
  shopId: string,
  ledger: ChargeLedger,
  operationId: string,
  opCharges: Charge[],
  window: BillingWindow,
  spans: SpanLike[],
  payments: { personId: string; amount: number; date: Date }[],
  options: RecalcOptions
): Promise<OperationChargeDiff | null> {
  const totalOldDays = opCharges.reduce((sum, c) => sum + c.daysCount, 0);
  const totalOldAmount = opCharges.reduce((sum, c) => sum + c.amount, 0);

  if (totalOldDays <= 0) return null;

  const windowStart = toBillingDay(window.startDate);
  const windowEndExclusive = addBillingDays(toBillingDay(window.endDate), 1);

  // New segments derived from the (updated) history spans, aggregated per
  // person — one person may hold several consecutive spans in one window.
  const newByPerson = new Map<
    string,
    { personName: string; days: number; startDate: Date }
  >();

  for (const segment of segmentWindowBySpans(spans, window)) {
    const h = segment.span;
    const existing = newByPerson.get(h.personId);
    if (existing) {
      existing.days += segment.days;
      existing.startDate = minDate(existing.startDate, segment.startDate);
    } else {
      newByPerson.set(h.personId, {
        personName: h.personName,
        days: segment.days,
        startDate: segment.startDate,
      });
    }
  }

  // Assign amounts at the rate the window was billed. For a monthly charge
  // the new days add up to the old ones, so the window total is kept exactly.
  const newList = allocateByDays(
    Array.from(newByPerson.entries()).map(([personId, value]) => ({
      personId,
      personName: value.personName,
      days: value.days,
      startDate: value.startDate,
    })),
    totalOldDays,
    totalOldAmount
  );

  // Nobody to bill in this window any more. Never silently delete the money.
  const noOccupantInWindow = newList.length === 0;

  // Old split, aggregated per person.
  const oldByPerson = new Map<
    string,
    { personName: string; days: number; amount: number }
  >();
  for (const c of opCharges) {
    const existing = oldByPerson.get(c.personId) ?? {
      personName: c.personName,
      days: 0,
      amount: 0,
    };
    existing.days += c.daysCount;
    existing.amount += c.amount;
    oldByPerson.set(c.personId, existing);
  }

  // Build the diff and detect whether anything actually changed.
  const personIds = new Set<string>([
    ...Array.from(oldByPerson.keys()),
    ...newList.map((n) => n.personId),
  ]);

  // Money already recorded inside this window, per person.
  const paidByPerson = new Map<string, number>();
  for (const p of payments) {
    const day = toBillingDay(p.date);
    if (day < windowStart || day >= windowEndExclusive) continue;
    paidByPerson.set(p.personId, (paidByPerson.get(p.personId) ?? 0) + p.amount);
  }

  let changed = false;
  let hasPaymentConflict = false;
  const perPerson: ChargeDiffPerson[] = [];
  for (const personId of Array.from(personIds)) {
    const old = oldByPerson.get(personId);
    const next = newList.find((n) => n.personId === personId);
    const oldDays = old?.days ?? 0;
    const oldAmount = old?.amount ?? 0;
    const newDays = next?.days ?? 0;
    const newAmount = next?.amount ?? 0;

    if (oldDays !== newDays || oldAmount !== newAmount) changed = true;

    const paidInWindow = paidByPerson.get(personId) ?? 0;
    // Charges leaving a person who has already paid into this window is the
    // exact condition that produces a phantom credit/debt pair.
    const needsPaymentReview = newAmount < oldAmount && paidInWindow > 0;
    if (needsPaymentReview) hasPaymentConflict = true;

    perPerson.push({
      personId,
      personName: next?.personName ?? old?.personName ?? "",
      oldDays,
      oldAmount,
      newDays,
      newAmount,
      paidInWindow,
      needsPaymentReview,
    });
  }

  if (!changed) return null;

  const diff: OperationChargeDiff = {
    ledger,
    operationId,
    operationName: opCharges[0].operationName,
    windowStart: windowStart.toISOString(),
    windowEnd: addBillingDays(windowEndExclusive, -1).toISOString(),
    perPerson,
    hasPaymentConflict,
    noOccupantInWindow,
  };

  // Applying an empty split would run the deleteMany and create nothing,
  // wiping a billed month with no trace. Leave the rows alone and let the
  // caller act on `noOccupantInWindow` instead.
  if (
    options.apply &&
    !noOccupantInWindow &&
    (options.shouldApply?.(diff) ?? true)
  ) {
    const template = opCharges[0];
    const flags = LEDGER_FLAGS[ledger];

    await tx.charge.deleteMany({
      where: { shopId, operationId, ...flags },
    });

    const newCharges: Prisma.ChargeCreateManyInput[] = newList
      .filter((n) => n.days > 0 && n.amount !== 0)
      .map((n) => ({
        title: template.title,
        amount: n.amount,
        shopId,
        plaque: template.plaque,
        personId: n.personId,
        personName: n.personName,
        date: n.startDate,
        operationId,
        operationName: template.operationName,
        daysCount: n.days,
        ...flags,
        description: template.description,
      }));

    if (newCharges.length) {
      await tx.charge.createMany({ data: newCharges });
    }
  }

  return diff;
}

function groupByOperation(charges: Charge[]): Map<string, Charge[]> {
  const byOperation = new Map<string, Charge[]>();
  for (const charge of charges) {
    const list = byOperation.get(charge.operationId) ?? [];
    list.push(charge);
    byOperation.set(charge.operationId, list);
  }
  return byOperation;
}

/**
 * Recompute (and optionally apply) the owner/renter split of every monthly
 * charge window of a shop, based on the current ShopHistory rows.
 *
 * Each window is rebuilt from the shop's own rows of that operation:
 *   windowStart = min(charge.date)
 *   totalDays   = Σ(charge.daysCount)      // authoritative length of the window
 *   window      = [windowStart, windowStart + totalDays)   (half-open)
 * A monthly charge bills vacant spans too, so its rows always cover the whole
 * window.
 *
 * Only windows whose split actually changed are returned. When `apply` is true
 * the affected charge rows are deleted and recreated inside the given
 * transaction, preserving the original `operationId`. `shouldApply` narrows
 * that to the windows it accepts; every changed window is still returned.
 */
export async function recomputeShopMonthlyCharges(
  tx: Prisma.TransactionClient,
  shopId: string,
  options: RecalcOptions
): Promise<OperationChargeDiff[]> {
  const charges = await tx.charge.findMany({
    where: { shopId, ...LEDGER_FLAGS.monthly },
    orderBy: { date: "asc" },
  });

  if (!charges.length) return [];

  // Load the temporal ownership/tenancy spans once (already reflects the edit).
  const histories = await tx.shopHistory.findMany({
    where: { shopId, type: { in: MONTHLY_SPAN_TYPES } },
    orderBy: { startDate: "asc" },
  });

  // Monthly payments of this shop, used only to report what a re-split would
  // strand on the wrong person. Never modified here.
  const payments = await tx.payment.findMany({
    where: { shopId, proprietor: false },
    select: { personId: true, amount: true, date: true },
  });

  const results: OperationChargeDiff[] = [];

  for (const [operationId, opCharges] of Array.from(
    groupByOperation(charges).entries()
  )) {
    const totalOldDays = opCharges.reduce((sum, c) => sum + c.daysCount, 0);
    if (totalOldDays <= 0) continue;

    const windowStart = toBillingDay(
      opCharges.reduce(
        (min, c) => (c.date < min ? c.date : min),
        opCharges[0].date
      )
    );
    // Window of exactly totalOldDays days, independent of any +1/-1 convention
    // differences between the original generators.
    const window: BillingWindow = {
      startDate: windowStart,
      // BillingWindow.endDate is the last billed day, i.e. inclusive.
      endDate: addBillingDays(windowStart, totalOldDays - 1),
    };

    const diff = await resplitWindow(
      tx,
      shopId,
      "monthly",
      operationId,
      opCharges,
      window,
      histories,
      payments,
      options
    );
    if (diff) results.push(diff);
  }

  return results;
}

/**
 * Recompute (and optionally apply) the renter split of every rent window of a
 * kiosk, parking, board or storage unit, based on the current renter spans.
 *
 * Rent bills renter days only, so this unit's own rows need not cover the
 * window. The window is the run's: a rent run bills every unit over the same
 * window, so it is rebuilt from all of that operation's rows —
 *   windowStart = min(charge.date)          over every unit of the run
 *   totalDays   = max(charge.daysCount)     a unit rented the whole window
 * The rate stays the one this unit was billed in that run.
 *
 * Also reports the rent runs this unit was not billed in but now has renter
 * days in (UnbilledRentWindow); those are never written.
 */
export async function recomputeShopRentCharges(
  tx: Prisma.TransactionClient,
  shopId: string,
  options: RentRecalcOptions
): Promise<ShopChargeRecalc> {
  if (options.changedDays === null) {
    return { diffs: [], unbilledRent: [] };
  }

  const touches = touchedBy(options.changedDays);

  const [charges, histories] = await Promise.all([
    tx.charge.findMany({
      where: { shopId, ...LEDGER_FLAGS.rent },
      orderBy: { date: "asc" },
    }),
    tx.shopHistory.findMany({
      where: { shopId, type: HistoryType.ActiveByRenter },
      orderBy: { startDate: "asc" },
    }),
  ]);

  const renterSpans = histories.filter(isRentBillableHistory);

  if (!charges.length && !renterSpans.length) {
    return { diffs: [], unbilledRent: [] };
  }

  // Every rent run's window, from all of its rows. One grouped query.
  const runs = await tx.charge.groupBy({
    by: ["operationId"],
    where: LEDGER_FLAGS.rent,
    _min: { date: true },
    _max: { daysCount: true },
  });

  const windowOf = (run: (typeof runs)[number]): BillingWindow | null => {
    const start = run._min.date;
    const days = run._max.daysCount ?? 0;
    if (!start || days <= 0) return null;
    const startDate = toBillingDay(start);
    return { startDate, endDate: addBillingDays(startDate, days - 1) };
  };

  // Rent payments: on these units a proprietor payment is rent.
  const payments = charges.length
    ? await tx.payment.findMany({
        where: { shopId, proprietor: true },
        select: { personId: true, amount: true, date: true },
      })
    : [];

  const byOperation = groupByOperation(charges);
  const diffs: OperationChargeDiff[] = [];
  const unbilled: { operationId: string; window: BillingWindow }[] = [];

  for (const run of runs) {
    const window = windowOf(run);
    if (!window || !touches(window)) continue;

    const opCharges = byOperation.get(run.operationId);
    if (opCharges) {
      const diff = await resplitWindow(
        tx,
        shopId,
        "rent",
        run.operationId,
        opCharges,
        window,
        renterSpans,
        payments,
        options
      );
      if (diff) diffs.push(diff);
    } else if (segmentWindowBySpans(renterSpans, window).length) {
      unbilled.push({ operationId: run.operationId, window });
    }
  }

  if (!unbilled.length) {
    return { diffs, unbilledRent: [] };
  }

  const operations = await tx.operation.findMany({
    where: { id: { in: unbilled.map((u) => u.operationId) } },
    select: { id: true, title: true },
  });
  const titleOf = new Map(operations.map((op) => [op.id, op.title]));

  const unbilledRent = unbilled.flatMap(({ operationId, window }) =>
    segmentWindowBySpans(renterSpans, window).map((segment) => ({
      operationId,
      operationName: titleOf.get(operationId) ?? "",
      windowStart: toBillingDay(window.startDate).toISOString(),
      windowEnd: toBillingDay(window.endDate).toISOString(),
      personName: segment.span.personName,
      days: segment.days,
    }))
  );
  unbilledRent.sort((a, b) => a.windowStart.localeCompare(b.windowStart));

  return { diffs, unbilledRent };
}

/** Whether a window contains any day of `changed`; everything does when no
 *  range is given. */
function touchedBy(changed: ChangedDays | undefined) {
  if (!changed) return () => true;
  const a = toBillingDay(changed.from);
  const b = toBillingDay(changed.to);
  const lo = a < b ? a : b;
  const hi = a < b ? b : a;
  return (window: BillingWindow) =>
    toBillingDay(window.startDate) < hi &&
    addBillingDays(toBillingDay(window.endDate), 1) > lo;
}

/** Both ledgers of a shop, monthly first, as the history edit needs them. */
export async function recomputeShopCharges(
  tx: Prisma.TransactionClient,
  shopId: string,
  options: RecalcOptions & { changedDays: ChangedDays | null }
): Promise<ShopChargeRecalc> {
  const monthly = await recomputeShopMonthlyCharges(tx, shopId, options);
  const rent = await recomputeShopRentCharges(tx, shopId, options);
  return {
    diffs: [...monthly, ...rent.diffs],
    unbilledRent: rent.unbilledRent,
  };
}
