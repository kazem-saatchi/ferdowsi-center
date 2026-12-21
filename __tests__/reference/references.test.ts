import findAllChargesReference from "@/app/api/actions/reference/getAllChargesReference";
import generateShopChargeReferenceList from "@/app/api/actions/reference/shopChargeReference";
import generateAnnualShopChargeReferenceList from "@/app/api/actions/reference/shopAnnualChargeReference";
import { db } from "@/lib/db";
import { errorMSG } from "@/utils/messages";

jest.mock("@/lib/db", () => {
  const model = () => ({ findMany: jest.fn(), deleteMany: jest.fn(), createMany: jest.fn() });
  return { db: { shop: model(), shopChargeReference: model(), $transaction: jest.fn() } };
});

jest.mock("@/utils/handleServerAction", () => {
  const run = async (fn: (u: unknown) => Promise<unknown>) => {
    try {
      return { success: true, data: await fn({ id: "admin", role: "ADMIN" }) };
    } catch (e) {
      return { success: false, message: (e as Error).message };
    }
  };
  return { handleServerAction: run, adminWriteAction: run, adminReadAction: run };
});

jest.mock("@/utils/localeDate", () => ({
  ...jest.requireActual("@/utils/localeDate"),
  currentJalaliYear: () => ({ toNumber: 1405 }),
}));

type M = Record<string, jest.Mock>;
const mock = db as unknown as Record<string, M> & { $transaction: jest.Mock };

const unit = (id: string, plaque: number, type: string, area: number, extra = {}) => ({
  id, plaque, type, area, ChargeAmount: null, RentAmount: null, ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(new Date("2026-12-21T08:00:00Z"));
  mock.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(mock));
  mock.shopChargeReference.deleteMany.mockResolvedValue({ count: 0 });
  mock.shopChargeReference.createMany.mockResolvedValue({ count: 0 });
});
afterEach(() => jest.useRealTimers());

describe("listing the references", () => {
  it("returns the monthly, rent and annual lists by plaque", async () => {
    mock.shopChargeReference.findMany
      .mockResolvedValueOnce([{ id: "m" }])
      .mockResolvedValueOnce([{ id: "r" }])
      .mockResolvedValueOnce([{ id: "a" }]);

    const result = await findAllChargesReference();

    expect(result.data).toEqual({
      success: true, message: expect.any(String),
      chargeList: [{ id: "m" }], rentList: [{ id: "r" }], annualChargeList: [{ id: "a" }],
    });
    expect(mock.shopChargeReference.findMany.mock.calls.map((c) => c[0])).toEqual([
      { where: { proprietor: false, shopType: { in: ["STORE", "OFFICE", "KIOSK"] } }, orderBy: { plaque: "asc" } },
      { where: { proprietor: true, forRent: true, shopType: { in: ["KIOSK", "PARKING", "BOARD", "STORAGE"] } }, orderBy: { plaque: "asc" } },
      { where: { proprietor: true, forRent: false, shopType: { in: ["STORE", "OFFICE"] } }, orderBy: { plaque: "asc" } },
    ]);
  });
});

describe("building the monthly and rent references", () => {
  const form = { storeConst: 14_150_000, storeMetric: 230_000, officeConst: 16_150_000, officeMetric: 35_000, savingPercent: 10 };

  beforeEach(() => {
    mock.shop.findMany.mockImplementation(async ({ where }) => {
      if (where.OR) return [unit("s1", 101, "STORE", 12.5), unit("o1", 501, "OFFICE", 40)];
      if (where.type === "KIOSK") return [unit("k1", 154, "KIOSK", 3, { ChargeAmount: 15_000_000, RentAmount: null })];
      return [unit("p1", 2001, "STORAGE", 6, { RentAmount: 10_000_000 })];
    });
  });

  it("replaces every monthly and rent reference", async () => {
    const result = await generateShopChargeReferenceList(form);

    expect(result.data).toEqual({ message: expect.any(String), chargesCreated: 2 });
    expect(mock.shop.findMany.mock.calls.map((c) => c[0])).toEqual([
      { where: { OR: [{ type: "OFFICE" }, { type: "STORE" }] }, orderBy: { plaque: "asc" } },
      { where: { type: "KIOSK" }, orderBy: { plaque: "asc" } },
      { where: { type: { in: ["PARKING", "BOARD", "STORAGE"] } }, orderBy: { plaque: "asc" } },
    ]);
    expect(mock.shopChargeReference.deleteMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { proprietor: false },
          { proprietor: true, forRent: true },
          // A rented-out unit's old annual reference would collide with its
          // new rent reference.
          { proprietor: true, shopId: { in: ["k1", "p1"] } },
        ],
      },
    });
    const base = { constantAmount: 0, metricAmount: 0, year: 1405 };
    expect(mock.shopChargeReference.createMany).toHaveBeenCalledWith({
      data: [
        // (12.5 × 230,000 + 14,150,000) × 1.1 = 18,727,500 → 18,700,000
        { shopId: "s1", plaque: 101, area: 12.5, constantAmount: 14_150_000, metricAmount: 230_000, totalAmount: 18_700_000, year: 1405, shopType: "STORE" },
        // (40 × 35,000 + 16,150,000) × 1.1 = 19,305,000 → 19,300,000
        { shopId: "o1", plaque: 501, area: 40, constantAmount: 16_150_000, metricAmount: 35_000, totalAmount: 19_300_000, year: 1405, shopType: "OFFICE" },
        { shopId: "k1", plaque: 154, area: 3, ...base, totalAmount: 15_000_000, proprietor: false, shopType: "KIOSK" },
        { shopId: "k1", plaque: 154, area: 3, ...base, totalAmount: 0, proprietor: true, forRent: true, shopType: "KIOSK" },
        { shopId: "p1", plaque: 2001, area: 6, ...base, totalAmount: 10_000_000, proprietor: true, forRent: true, shopType: "STORAGE" },
      ],
    });
  });

  it("refuses when there is no store or office", async () => {
    mock.shop.findMany.mockResolvedValue([]);
    expect(await generateShopChargeReferenceList(form)).toEqual({ success: false, message: "هیچ واحد فعالی برای ساخت لیست مرجع پیدا نشد." });
    expect(mock.shopChargeReference.deleteMany).not.toHaveBeenCalled();
  });

  it.each([
    ["a fraction", { storeMetric: 230_000.5 }],
    ["a negative amount", { officeConst: -1 }],
  ])("refuses %s, which the whole-number columns cannot hold", async (_label, change) => {
    const result = await generateShopChargeReferenceList({ ...form, ...change });
    expect(result).toEqual({ success: false, message: errorMSG.invalidReferenceAmount });
    expect(mock.shopChargeReference.deleteMany).not.toHaveBeenCalled();
  });

  it("takes a fractional saving percent", async () => {
    expect((await generateShopChargeReferenceList({ ...form, savingPercent: 2.5 })).success).toBe(true);
  });

  it("refuses a form that is not numbers", async () => {
    const result = await generateShopChargeReferenceList({ ...form, storeConst: "x" as never });
    expect(result.success).toBe(false);
    expect(mock.shop.findMany).not.toHaveBeenCalled();
  });
});

describe("building the annual references", () => {
  beforeEach(() => {
    mock.shop.findMany.mockResolvedValue([unit("s1", 101, "STORE", 12.5), unit("o1", 501, "OFFICE", 40)]);
  });

  it("replaces the stores' and offices' مالکانه references", async () => {
    const result = await generateAnnualShopChargeReferenceList({ storeMetric: 1_234_567, officeMetric: 500_000 });

    expect(result.data).toEqual({ message: expect.any(String), chargesCreated: 2 });
    expect(mock.shop.findMany).toHaveBeenCalledWith({ where: { OR: [{ type: "OFFICE" }, { type: "STORE" }] }, orderBy: { plaque: "asc" } });
    expect(mock.shopChargeReference.deleteMany).toHaveBeenCalledWith({ where: { shopId: { in: ["s1", "o1"] }, proprietor: true } });
    expect(mock.shopChargeReference.createMany).toHaveBeenCalledWith({
      data: [
        // 12.5 × 1,234,567 = 15,432,087.5 → floored to 15,400,000
        { shopId: "s1", plaque: 101, area: 12.5, constantAmount: 0, metricAmount: 1_234_567, totalAmount: 15_400_000, year: 1405, proprietor: true, forRent: false, shopType: "STORE" },
        { shopId: "o1", plaque: 501, area: 40, constantAmount: 0, metricAmount: 500_000, totalAmount: 20_000_000, year: 1405, proprietor: true, forRent: false, shopType: "OFFICE" },
      ],
    });
  });

  it.each([[{ storeMetric: 1.5, officeMetric: 1 }], [{ storeMetric: 1, officeMetric: -5 }]])(
    "refuses %p", async (form) => {
      expect(await generateAnnualShopChargeReferenceList(form)).toEqual({ success: false, message: errorMSG.invalidReferenceAmount });
      expect(mock.shopChargeReference.createMany).not.toHaveBeenCalled();
    }
  );

  it("refuses when there is no store or office", async () => {
    mock.shop.findMany.mockResolvedValue([]);
    expect(await generateAnnualShopChargeReferenceList({ storeMetric: 1, officeMetric: 1 })).toEqual({
      success: false, message: "هیچ واحد فعالی برای ساخت لیست مرجع پیدا نشد.",
    });
  });
});

describe("the values the current references were built from", () => {
  const { inferReferenceInputs } = jest.requireActual("@/server/references/queries");
  const { monthlyTotal, annualTotal } = jest.requireActual("@/server/references/amounts");
  const monthly = (shopType: string, area: number, constantAmount: number, metricAmount: number, saving: number) => ({
    shopType, proprietor: false, forRent: false, area, constantAmount, metricAmount,
    totalAmount: monthlyTotal(area, metricAmount, constantAmount, saving),
  });
  const annual = (shopType: string, area: number, metricAmount: number) => ({
    shopType, proprietor: true, forRent: false, area, constantAmount: 0, metricAmount, totalAmount: annualTotal(area, metricAmount),
  });
  // Areas varied enough that only one saving percent reproduces every total.
  const areas = [3.2, 7.75, 12.5, 18.1, 26.4, 33.3, 41.9, 55.05, 64.2, 97.6];

  it("reads the amounts back and finds the one saving percent that fits", () => {
    const refs = [
      ...areas.map((a) => monthly("STORE", a, 14_150_000, 230_000, 12.5)),
      ...areas.map((a) => monthly("OFFICE", a, 16_150_000, 35_000, 12.5)),
      ...areas.map((a) => annual("STORE", a, 1_200_000)),
    ];

    expect(inferReferenceInputs(refs)).toEqual({
      monthly: { storeConst: 14_150_000, storeMetric: 230_000, officeConst: 16_150_000, officeMetric: 35_000, savingPercent: 12.5 },
      annual: { storeMetric: 1_200_000, officeMetric: null },
    });
  });

  it("leaves blank what the references disagree on or cannot tell", () => {
    const refs = [monthly("STORE", 10, 1_000_000, 100_000, 0), monthly("STORE", 20, 2_000_000, 100_000, 0)];
    const { monthly: m } = inferReferenceInputs(refs);
    expect(m).toMatchObject({ storeConst: null, storeMetric: 100_000, officeConst: null, savingPercent: null });
  });

  it("is all blank with no references", () => {
    expect(inferReferenceInputs([])).toEqual({
      monthly: { storeConst: null, storeMetric: null, officeConst: null, officeMetric: null, savingPercent: null },
      annual: { storeMetric: null, officeMetric: null },
    });
  });

  it("are served to the forms", async () => {
    const getReferenceInputs = jest.requireActual("@/app/api/actions/reference/getReferenceInputs").default;
    mock.shopChargeReference.findMany.mockResolvedValue([]);
    expect((await getReferenceInputs()).data).toEqual(inferReferenceInputs([]));
    expect(mock.shopChargeReference.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { shopType: { in: ["STORE", "OFFICE"] }, forRent: false },
    }));
  });
});
