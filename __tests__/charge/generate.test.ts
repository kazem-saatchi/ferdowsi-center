import { Prisma, ShopHistory } from "@prisma/client";
import {
  annualSkippedMessage,
  createAnnualProprietorCharges,
  createChargeByAmountForShops,
  createMonthlyChargesForAllShops,
  createRentChargesForRentableUnits,
  monthlySkippedMessage,
  rentSkippedMessage,
} from "@/server/charges/generate";
import { db } from "@/lib/db";
import { errorMSG } from "@/utils/messages";
import { chargeAmountSchema } from "@/schema/chargeSchema";

jest.mock("@/lib/db", () => ({
  db: {
    shopHistory: { findMany: jest.fn() },
    shopChargeReference: { findMany: jest.fn() },
    shop: { findMany: jest.fn() },
    operation: { create: jest.fn() },
    charge: { createMany: jest.fn() },
    $transaction: jest.fn(),
  },
}));

/** The client handed to the transaction callback. Kept apart from `db` so a
 *  test can tell a write inside the transaction from one outside it. */
const tx = {
  operation: { create: jest.fn() },
  charge: { createMany: jest.fn() },
};

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const WINDOW = { startDate: d("2025-07-22"), endDate: d("2025-08-21") };
const TITLE = "شارژ مرداد 1404";

function history(over: Partial<ShopHistory>): ShopHistory {
  return {
    id: `history-${over.shopId}`,
    shopId: "shop-1",
    plaque: 101,
    personId: "owner-1",
    personName: "مالک",
    type: "ActiveByOwner",
    startDate: d("2024-01-01"),
    endDate: null,
    isActive: true,
    shopType: "OFFICE",
    createdAt: d("2024-01-01"),
    ...over,
  };
}

const reference = (shopId: string, totalAmount: number) => ({
  shopId,
  totalAmount,
  proprietor: false,
  forRent: false,
});

let created: Prisma.ChargeCreateManyInput[] = [];

beforeEach(() => {
  jest.clearAllMocks();
  created = [];
  (db.$transaction as jest.Mock).mockImplementation(
    async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)
  );
  tx.operation.create.mockResolvedValue({ id: "op-1", title: TITLE });
  tx.charge.createMany.mockImplementation(
    async (args: { data: Prisma.ChargeCreateManyInput[] }) => {
      created.push(...args.data);
      return { count: args.data.length };
    }
  );
  (db.shopHistory.findMany as jest.Mock).mockResolvedValue([
    history({ shopId: "shop-1", plaque: 101 }),
    history({ shopId: "shop-2", plaque: 102 }),
  ]);
});

describe("a charge run that fails leaves no operation behind", () => {
  it("monthly run with no reference list", async () => {
    (db.shopChargeReference.findMany as jest.Mock).mockResolvedValue([]);

    await expect(
      createMonthlyChargesForAllShops({ ...WINDOW, title: TITLE })
    ).rejects.toThrow();

    expect(db.operation.create).not.toHaveBeenCalled();
    expect(tx.operation.create).not.toHaveBeenCalled();
  });

  it("monthly run where no shop has a positive reference", async () => {
    (db.shopChargeReference.findMany as jest.Mock).mockResolvedValue([
      reference("shop-1", 0),
    ]);

    await expect(
      createMonthlyChargesForAllShops({ ...WINDOW, title: TITLE })
    ).rejects.toThrow(errorMSG.noChargeGenerated);

    expect(db.operation.create).not.toHaveBeenCalled();
    expect(tx.operation.create).not.toHaveBeenCalled();
  });

  it("shop-list charge naming a shop that does not exist", async () => {
    (db.shop.findMany as jest.Mock).mockResolvedValue([]);

    await expect(
      createChargeByAmountForShops({
        date: d("2025-08-01"),
        amount: 500_000,
        title: TITLE,
        shopIdList: ["missing"],
        proprietor: false,
        description: "",
      })
    ).rejects.toThrow(errorMSG.shopNotFound);

    expect(db.operation.create).not.toHaveBeenCalled();
    expect(tx.operation.create).not.toHaveBeenCalled();
  });

  it("the operation is rolled back with the charges if the insert fails", async () => {
    (db.shopChargeReference.findMany as jest.Mock).mockResolvedValue([
      reference("shop-1", 3_100_000),
    ]);
    tx.charge.createMany.mockRejectedValue(new Error("insert failed"));

    await expect(
      createMonthlyChargesForAllShops({ ...WINDOW, title: TITLE })
    ).rejects.toThrow("insert failed");

    // Both writes went through the transaction client, so the rejection rolls
    // the operation back too; nothing was written outside it.
    expect(tx.operation.create).toHaveBeenCalledTimes(1);
    expect(db.operation.create).not.toHaveBeenCalled();
  });
});

describe("a charge run that succeeds", () => {
  it("creates the operation in the transaction and links every row to it", async () => {
    (db.shopChargeReference.findMany as jest.Mock).mockResolvedValue([
      reference("shop-1", 3_100_000),
      reference("shop-2", 6_200_000),
    ]);

    const result = await createMonthlyChargesForAllShops({
      ...WINDOW,
      title: TITLE,
    });

    expect(result.success).toBe(true);
    expect(tx.operation.create).toHaveBeenCalledTimes(1);
    expect(created).toHaveLength(2);
    expect(created.every((c) => c.operationId === "op-1")).toBe(true);
    expect(created.every((c) => c.operationName === TITLE)).toBe(true);
    expect(created.map((c) => c.amount)).toEqual([3_100_000, 6_200_000]);
  });

  it("monthly run names the units it skipped for want of a reference", async () => {
    (db.shopHistory.findMany as jest.Mock).mockResolvedValue([
      history({ shopId: "shop-1", plaque: 101 }),
      history({ shopId: "shop-2", plaque: 102, shopType: "KIOSK" }),
      history({ shopId: "shop-3", plaque: 103 }),
      // Parking has no monthly charge, so no reference is expected.
      history({ shopId: "shop-4", plaque: 2001, shopType: "PARKING" }),
    ]);
    (db.shopChargeReference.findMany as jest.Mock).mockResolvedValue([
      reference("shop-1", 3_100_000),
      reference("shop-3", 0),
    ]);

    const result = await createMonthlyChargesForAllShops({ ...WINDOW, title: TITLE });

    expect(created.map((c) => c.shopId)).toEqual(["shop-1"]);
    expect(result.message).toContain(monthlySkippedMessage([102, 103]));
    expect(result.message).not.toContain("۲۰۰۱");
  });

  it("monthly run with nothing skipped says only that it succeeded", async () => {
    (db.shopChargeReference.findMany as jest.Mock).mockResolvedValue([
      reference("shop-1", 3_100_000),
      reference("shop-2", 6_200_000),
    ]);
    const result = await createMonthlyChargesForAllShops({ ...WINDOW, title: TITLE });
    expect(result.message).not.toContain("پیدا نشد");
  });

  it("rent run names a rented unit with no rent reference", async () => {
    (db.shopHistory.findMany as jest.Mock).mockResolvedValue([
      history({ shopId: "board", plaque: 1020, shopType: "BOARD", type: "ActiveByRenter", personId: "r1" }),
      history({ shopId: "kiosk", plaque: 154, shopType: "KIOSK", type: "ActiveByRenter", personId: "r2" }),
      // Not rented: never billed rent, so not reported either.
      history({ shopId: "parking", plaque: 2002, shopType: "PARKING", type: "ActiveByOwner" }),
    ]);
    (db.shopChargeReference.findMany as jest.Mock).mockResolvedValue([
      { ...reference("board", 1_000_000), proprietor: true, forRent: true },
    ]);

    const result = await createRentChargesForRentableUnits({ ...WINDOW, title: TITLE });

    expect(created.map((c) => c.shopId)).toEqual(["board"]);
    expect(result.message).toContain(rentSkippedMessage([154]));
    expect(result.message).not.toContain("۲۰۰۲");
  });

  it("annual run skips shops without a reference and names them", async () => {
    (db.shop.findMany as jest.Mock).mockResolvedValue([
      { id: "shop-1", plaque: 101, ownerId: "owner-1", ownerName: "مالک ۱" },
      { id: "shop-12", plaque: 12, ownerId: "owner-2", ownerName: "مالک ۲" },
      { id: "shop-3", plaque: 3, ownerId: "owner-3", ownerName: "مالک ۳" },
    ]);
    (db.shopChargeReference.findMany as jest.Mock).mockResolvedValue([
      { ...reference("shop-1", 9_000_000), proprietor: true },
      { ...reference("shop-3", 0), proprietor: true },
    ]);

    const result = await createAnnualProprietorCharges({
      year: "1404",
      title: TITLE,
      storeMetric: 0,
      officeMetric: 0,
    });

    expect(created).toHaveLength(1);
    expect(created[0].shopId).toBe("shop-1");
    expect(created.every((c) => typeof c.amount === "number")).toBe(true);
    expect(result.message).toContain(annualSkippedMessage([3, 12]));
  });

  it("annual run with no billable shop writes nothing", async () => {
    (db.shop.findMany as jest.Mock).mockResolvedValue([
      { id: "shop-1", plaque: 101, ownerId: "owner-1", ownerName: "مالک" },
    ]);
    (db.shopChargeReference.findMany as jest.Mock).mockResolvedValue([]);

    await expect(
      createAnnualProprietorCharges({
        year: "1404",
        title: TITLE,
        storeMetric: 0,
        officeMetric: 0,
      })
    ).rejects.toThrow(errorMSG.noChargeGenerated);

    expect(tx.operation.create).not.toHaveBeenCalled();
  });

  it("annual run writes the operation and rows together", async () => {
    (db.shop.findMany as jest.Mock).mockResolvedValue([
      { id: "shop-1", plaque: 101, ownerId: "owner-1", ownerName: "مالک" },
    ]);
    (db.shopChargeReference.findMany as jest.Mock).mockResolvedValue([
      { ...reference("shop-1", 9_000_000), proprietor: true },
    ]);

    await createAnnualProprietorCharges({
      year: "1404",
      title: TITLE,
      storeMetric: 0,
      officeMetric: 0,
    });

    expect(tx.operation.create).toHaveBeenCalledTimes(1);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({
      operationId: "op-1",
      amount: 9_000_000,
      personId: "owner-1",
      proprietor: true,
    });
  });
});

describe("charge amounts typed by the admin", () => {
  const shopListCharge = (amount: number) =>
    createChargeByAmountForShops({
      date: d("2025-08-01"),
      amount,
      title: TITLE,
      shopIdList: ["shop-1"],
      proprietor: false,
      description: "",
    });

  it.each([1500.5, 0.1, 3_000_000_000, -3_000_000_000, NaN])(
    "rejects %p before touching the database",
    async (amount) => {
      await expect(shopListCharge(amount)).rejects.toThrow(
        errorMSG.invalidAmount
      );
      expect(db.shop.findMany).not.toHaveBeenCalled();
      expect(db.$transaction).not.toHaveBeenCalled();
    }
  );

  it.each([500_000, -250_000, 2_147_483_647])("accepts %p", (amount) => {
    expect(chargeAmountSchema.safeParse(amount).success).toBe(true);
  });
});
