import { Charge, Payment, Prisma, ShopHistory } from "@prisma/client";
import {
  recomputeShopCharges,
  recomputeShopRentCharges,
} from "@/server/charges/recalc";

const KIOSK = "kiosk-7";
const OTHER = "kiosk-8";
const MANAGEMENT = { id: "management", name: "مدیریت ساختمان" };
const RENTER_A = { id: "renter-a", name: "علی رضایی" };
const RENTER_B = { id: "renter-b", name: "سارا احمدی" };

/** A billing day: UTC midnight of the Tehran calendar date. */
const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** مرداد 1404: 31 days. */
const MORDAD = { start: "2025-07-23", days: 31 };
/** تیر 1404: 31 days, the month before. */
const TIR = { start: "2025-06-22", days: 31 };

let seq = 0;

function rent(over: Partial<Charge>): Charge {
  return {
    id: `charge-${++seq}`,
    title: "اجاره ماهانه مرداد ۱۴۰۴",
    amount: 0,
    shopId: KIOSK,
    plaque: 7,
    personId: RENTER_A.id,
    personName: RENTER_A.name,
    date: d(MORDAD.start),
    operationId: "rent-mordad",
    operationName: "اجاره ماهانه مرداد ۱۴۰۴",
    daysCount: MORDAD.days,
    proprietor: true,
    description: "",
    forRent: true,
    bankTransactionId: null,
    ...over,
  };
}

/** Another unit rented the whole month, as on every real run: it fixes the
 *  run's window, whatever the kiosk under test was billed. */
const otherUnitFullMonth = (operationId = "rent-mordad", start = MORDAD.start) =>
  rent({
    shopId: OTHER,
    plaque: 8,
    personId: "renter-other",
    personName: "مستاجر دیگر",
    amount: 5_000_000,
    date: d(start),
    operationId,
  });

function span(over: Partial<ShopHistory>): ShopHistory {
  return {
    id: `history-${++seq}`,
    shopId: KIOSK,
    plaque: 7,
    personId: RENTER_A.id,
    personName: RENTER_A.name,
    type: "ActiveByRenter",
    startDate: d("2024-01-01"),
    endDate: null,
    isActive: true,
    shopType: "KIOSK",
    createdAt: d("2024-01-01"),
    ...over,
  };
}

function payment(over: Partial<Payment>): Payment {
  return {
    id: `payment-${++seq}`,
    amount: 0,
    title: "اجاره",
    shopId: KIOSK,
    plaque: 7,
    personId: RENTER_A.id,
    personName: RENTER_A.name,
    date: d("2025-08-01"),
    proprietor: true,
    type: "BANK_TRANSFER",
    description: "",
    receiptImageUrl: "",
    bankTransactionId: null,
    ...over,
  };
}

type Where = Record<string, unknown>;

const matches = (row: Record<string, unknown>, where: Where = {}) =>
  Object.entries(where).every(([key, value]) => {
    if (value && typeof value === "object" && "in" in value) {
      return (value as { in: unknown[] }).in.includes(row[key]);
    }
    return row[key] === value;
  });

/**
 * In-memory stand-in for the Prisma transaction client that honours the
 * equality filters the recalculation uses, so monthly and rent rows, owner and
 * renter spans, and the two shops stay apart as they do in the database.
 */
function makeTx(data: {
  charges: Charge[];
  histories: ShopHistory[];
  payments?: Payment[];
}) {
  const deleted: Where[] = [];
  const created: Prisma.ChargeCreateManyInput[] = [];

  const tx = {
    charge: {
      findMany: async ({ where }: { where: Where }) =>
        data.charges.filter((c) => matches(c as never, where)),
      groupBy: async ({ where }: { where: Where }) => {
        const runs = new Map<string, { _min: { date: Date }; _max: { daysCount: number } }>();
        for (const c of data.charges.filter((c) => matches(c as never, where))) {
          const run = runs.get(c.operationId) ?? {
            _min: { date: c.date },
            _max: { daysCount: c.daysCount },
          };
          if (c.date < run._min.date) run._min.date = c.date;
          if (c.daysCount > run._max.daysCount) run._max.daysCount = c.daysCount;
          runs.set(c.operationId, run);
        }
        return Array.from(runs, ([operationId, run]) => ({ operationId, ...run }));
      },
      deleteMany: async ({ where }: { where: Where }) => {
        deleted.push(where);
        return { count: 0 };
      },
      createMany: async (args: { data: Prisma.ChargeCreateManyInput[] }) => {
        created.push(...args.data);
        return { count: args.data.length };
      },
    },
    shopHistory: {
      findMany: async ({ where }: { where: Where }) =>
        data.histories.filter((h) => matches(h as never, where)),
    },
    payment: {
      findMany: async ({ where }: { where: Where }) =>
        (data.payments ?? []).filter((p) => matches(p as never, where)),
    },
    operation: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.map((id) => ({ id, title: `عملیات ${id}` })),
    },
  } as unknown as Prisma.TransactionClient;

  return { tx, deleted, created };
}

describe("rent recalculation after a history date change", () => {
  it("moves rent between two renters and keeps the month's total", async () => {
    // Billed with the handover on 17 مرداد; the date is now moved to 10 مرداد.
    const { tx, created, deleted } = makeTx({
      charges: [
        rent({ amount: 1_600_000, daysCount: 16 }),
        rent({
          personId: RENTER_B.id,
          personName: RENTER_B.name,
          amount: 1_500_000,
          daysCount: 15,
          date: d("2025-08-08"),
        }),
        otherUnitFullMonth(),
      ],
      histories: [
        span({ endDate: d("2025-08-01") }),
        span({
          personId: RENTER_B.id,
          personName: RENTER_B.name,
          startDate: d("2025-08-01"),
        }),
      ],
    });

    const { diffs } = await recomputeShopRentCharges(tx, KIOSK, { apply: true });

    expect(diffs).toHaveLength(1);
    expect(diffs[0].ledger).toBe("rent");
    expect(created.map((c) => [c.personId, c.daysCount, c.amount])).toEqual([
      [RENTER_A.id, 9, 900_000],
      [RENTER_B.id, 22, 2_200_000],
    ]);
    expect(created.every((c) => c.proprietor && c.forRent)).toBe(true);
    expect(deleted).toEqual([
      { shopId: KIOSK, operationId: "rent-mordad", proprietor: true, forRent: true },
    ]);
  });

  it("bills more rent when a move-in date is moved earlier", async () => {
    // Rented from 11 مرداد (21 of 31 days); the move-in is corrected to 1 مرداد.
    const { tx, created } = makeTx({
      charges: [
        rent({ amount: 2_100_000, daysCount: 21, date: d("2025-08-02") }),
        otherUnitFullMonth(),
      ],
      histories: [span({ startDate: d(MORDAD.start) })],
    });

    const { diffs } = await recomputeShopRentCharges(tx, KIOSK, { apply: true });

    expect(diffs[0].perPerson).toEqual([
      expect.objectContaining({ oldDays: 21, oldAmount: 2_100_000, newDays: 31, newAmount: 3_100_000 }),
    ]);
    expect(created).toEqual([
      expect.objectContaining({ personId: RENTER_A.id, daysCount: 31, amount: 3_100_000, date: d(MORDAD.start) }),
    ]);
  });

  it("bills less rent when a move-out date is moved earlier", async () => {
    // Billed the full month; the tenancy actually ended on 21 مرداد.
    const { tx, created } = makeTx({
      charges: [rent({ amount: 3_100_000 }), otherUnitFullMonth()],
      histories: [
        span({ endDate: d("2025-08-12") }),
        span({
          personId: MANAGEMENT.id,
          personName: MANAGEMENT.name,
          type: "InActive",
          startDate: d("2025-08-12"),
        }),
      ],
    });

    await recomputeShopRentCharges(tx, KIOSK, { apply: true });

    // The vacant days are not rent: nothing is billed to management.
    expect(created).toEqual([
      expect.objectContaining({ personId: RENTER_A.id, daysCount: 20, amount: 2_000_000 }),
    ]);
  });

  it("leaves the rows alone when no renter is left in the window", async () => {
    const { tx, created, deleted } = makeTx({
      charges: [rent({ amount: 3_100_000 }), otherUnitFullMonth()],
      histories: [span({ startDate: d("2025-09-01") })],
    });

    const { diffs } = await recomputeShopRentCharges(tx, KIOSK, { apply: true });

    expect(diffs[0].noOccupantInWindow).toBe(true);
    expect(deleted).toEqual([]);
    expect(created).toEqual([]);
  });

  it("reports nothing when the rent split did not change", async () => {
    const { tx, created } = makeTx({
      charges: [rent({ amount: 3_100_000 }), otherUnitFullMonth()],
      histories: [span({})],
    });

    const result = await recomputeShopRentCharges(tx, KIOSK, { apply: true });

    expect(result).toEqual({ diffs: [], unbilledRent: [] });
    expect(created).toEqual([]);
  });

  it("flags a renter who paid for days that move away from them", async () => {
    const { tx } = makeTx({
      charges: [rent({ amount: 3_100_000 }), otherUnitFullMonth()],
      histories: [
        span({ endDate: d("2025-08-12") }),
        span({ personId: RENTER_B.id, personName: RENTER_B.name, startDate: d("2025-08-12") }),
      ],
      payments: [payment({ amount: 3_100_000 })],
    });

    const { diffs } = await recomputeShopRentCharges(tx, KIOSK, { apply: false });

    expect(diffs[0].hasPaymentConflict).toBe(true);
    expect(diffs[0].perPerson.find((p) => p.personId === RENTER_A.id)).toMatchObject({
      paidInWindow: 3_100_000,
      needsPaymentReview: true,
    });
  });

  it("reports a rent run the unit now has renter days in but was never billed", async () => {
    // تیر was billed for the other unit only, while the kiosk stood empty. The
    // move-in is now backdated into تیر.
    const { tx, created } = makeTx({
      charges: [
        otherUnitFullMonth("rent-tir", TIR.start),
        rent({ amount: 3_100_000 }),
        otherUnitFullMonth(),
      ],
      histories: [span({ startDate: d("2025-07-13") })],
    });

    const { diffs, unbilledRent } = await recomputeShopRentCharges(tx, KIOSK, {
      apply: true,
    });

    expect(diffs).toEqual([]);
    expect(unbilledRent).toEqual([
      {
        operationId: "rent-tir",
        operationName: "عملیات rent-tir",
        windowStart: d(TIR.start).toISOString(),
        windowEnd: d("2025-07-22").toISOString(),
        personName: RENTER_A.name,
        days: 10,
      },
    ]);
    expect(created).toEqual([]);
  });

  it("does not treat a monthly charge or an owner span as rent", async () => {
    const monthly = rent({
      proprietor: false,
      forRent: false,
      personId: MANAGEMENT.id,
      personName: MANAGEMENT.name,
      amount: 500_000,
      operationId: "charge-mordad",
    });
    const { tx } = makeTx({
      charges: [monthly, rent({ amount: 3_100_000 }), otherUnitFullMonth()],
      histories: [
        span({ endDate: d("2025-08-12") }),
        span({
          personId: MANAGEMENT.id,
          personName: MANAGEMENT.name,
          type: "ActiveByOwner",
          startDate: d("2025-08-12"),
        }),
      ],
    });

    const { diffs } = await recomputeShopCharges(tx, KIOSK, {
      apply: false,
      changedDays: { from: d("2025-08-23"), to: d("2025-08-12") },
    });

    const rentDiff = diffs.find((diff) => diff.ledger === "rent");
    const monthlyDiff = diffs.find((diff) => diff.ledger === "monthly");
    // Rent stays with the renter's days only; management is never billed rent.
    expect(rentDiff?.perPerson.map((p) => p.personId)).toEqual([RENTER_A.id]);
    // The monthly charge is re-split over owner and renter spans as before.
    expect(monthlyDiff?.perPerson.map((p) => p.personId).sort()).toEqual(
      [MANAGEMENT.id, RENTER_A.id].sort()
    );
  });

  describe("only the months the edit touched", () => {
    // تیر was billed to a renter the history no longer has: a discrepancy that
    // predates the edit. Moving a date inside مرداد must not touch it.
    const data = () => ({
      charges: [
        rent({
          operationId: "rent-tir",
          operationName: "اجاره ماهانه تیر ۱۴۰۴",
          date: d(TIR.start),
          amount: 3_100_000,
        }),
        otherUnitFullMonth("rent-tir", TIR.start),
        rent({ amount: 3_100_000 }),
        otherUnitFullMonth(),
      ],
      histories: [
        span({ startDate: d(MORDAD.start), endDate: d("2025-08-12") }),
        span({ personId: RENTER_B.id, personName: RENTER_B.name, startDate: d("2025-08-12") }),
      ],
    });

    it("re-splits the edited month and leaves an untouched month alone", async () => {
      const { tx, deleted } = makeTx(data());

      const { diffs } = await recomputeShopCharges(tx, KIOSK, {
        apply: true,
        // The handover was on 1 شهریور and is moved back to 21 مرداد.
        changedDays: { from: d("2025-08-23"), to: d("2025-08-12") },
      });

      expect(diffs.map((diff) => diff.operationId)).toEqual(["rent-mordad"]);
      expect(deleted.map((where) => where.operationId)).toEqual(["rent-mordad"]);
    });

    it("touches no rent for an ownership edit", async () => {
      const { tx, deleted } = makeTx(data());

      const { diffs, unbilledRent } = await recomputeShopCharges(tx, KIOSK, {
        apply: true,
        changedDays: null,
      });

      expect(diffs.filter((diff) => diff.ledger === "rent")).toEqual([]);
      expect(unbilledRent).toEqual([]);
      expect(deleted).toEqual([]);
    });

    it("checks every month when no range is given", async () => {
      const { tx } = makeTx(data());

      const { diffs } = await recomputeShopRentCharges(tx, KIOSK, { apply: false });

      expect(diffs.map((diff) => diff.operationId).sort()).toEqual(
        ["rent-mordad", "rent-tir"].sort()
      );
    });
  });
});
