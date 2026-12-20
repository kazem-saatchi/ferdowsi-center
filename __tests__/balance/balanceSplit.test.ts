import { findAllShopsBalance } from "@/server/balances/lists";
import { getShopBalance } from "@/server/balances/shop";
import { db } from "@/lib/db";

jest.mock("@/lib/db", () => ({
  db: {
    shop: { findMany: jest.fn(), findUnique: jest.fn() },
    person: { findUnique: jest.fn(), findMany: jest.fn() },
    charge: { groupBy: jest.fn(), findMany: jest.fn() },
    payment: { groupBy: jest.fn(), findMany: jest.fn() },
    bankTransaction: { aggregate: jest.fn() },
  },
}));

const lastBank = new Date("2025-09-01T00:00:00Z");

beforeEach(() => {
  jest.clearAllMocks();
  (db.bankTransaction.aggregate as jest.Mock).mockResolvedValue({
    _max: { date: lastBank },
  });
  (db.person.findMany as jest.Mock).mockResolvedValue([]);
});

const sum = (shopId: string, personId: string, amount: number) => ({
  shopId,
  personId,
  _sum: { amount },
});

describe("findAllShopsBalance", () => {
  it("splits each unit between its current renter and its owner", async () => {
    (db.shop.findMany as jest.Mock).mockResolvedValue([
      { id: "s1", plaque: 1, ownerName: "مالک", renterName: "مستاجر", renterId: "r1" },
      { id: "s2", plaque: 2, ownerName: "مالک ۲", renterName: null, renterId: null },
    ]);
    // s1: the renter owes 300 of 1000 and paid 100; a departed renter (r0)
    // left 500 unpaid, which falls to the owner. s2 has no renter.
    (db.charge.groupBy as jest.Mock).mockResolvedValue([
      sum("s1", "r1", 300),
      sum("s1", "o1", 200),
      sum("s1", "r0", 500),
      sum("s2", "o2", 400),
    ]);
    (db.payment.groupBy as jest.Mock).mockResolvedValue([
      sum("s1", "r1", 100),
      sum("s1", "o1", 200),
      sum("s2", "o2", 400),
      sum("gone", "x", 999),
    ]);

    const result = await findAllShopsBalance(false);

    expect(result.shopsData).toEqual([
      {
        plaque: 1,
        ownerName: "مالک",
        renterName: "مستاجر",
        totalBalance: -700,
        ownerBalance: -500,
        renterBalance: -200,
      },
      {
        plaque: 2,
        ownerName: "مالک ۲",
        renterName: null,
        totalBalance: 0,
        ownerBalance: 0,
        renterBalance: 0,
      },
    ]);
    expect(result.totalCount).toBe(2);
    expect(result.lastBankTransactionDate).toBe(lastBank);
    expect((db.charge.groupBy as jest.Mock).mock.calls[0][0].where).toEqual({
      proprietor: false,
      shop: { type: { in: ["STORE", "OFFICE", "KIOSK"] } },
    });
  });
});

describe("getShopBalance", () => {
  const charge = (id: string, personId: string, amount: number, proprietor = false) => ({
    id, personId, personName: personId, amount, proprietor,
    title: `t-${id}`, date: new Date("2025-08-01T00:00:00Z"),
  });
  const payment = (id: string, personId: string, amount: number, proprietor = false) => ({
    id, personId, personName: personId, amount, proprietor,
    title: "x", date: new Date("2025-08-02T00:00:00Z"), bankTransactionId: null,
  });

  beforeEach(() => {
    (db.shop.findUnique as jest.Mock).mockResolvedValue({
      id: "s1", plaque: 1, type: "STORE", ownerId: "o1", renterId: "r1",
    });
    (db.person.findUnique as jest.Mock).mockResolvedValue({
      firstName: "a", lastName: "b", phoneOne: "0",
    });
    (db.charge.findMany as jest.Mock).mockImplementation(async ({ where, distinct }) => {
      const rows = [charge("c1", "r1", 300), charge("c2", "r0", 500), charge("c3", "o1", 1000, true)];
      if (distinct) return rows.map(({ personId, personName }) => ({ personId, personName }));
      return where.personId ? rows.filter((r) => r.personId === where.personId) : rows;
    });
    (db.payment.findMany as jest.Mock).mockImplementation(async ({ where }) => {
      const rows = [
        payment("p1", "r1", 100),
        payment("p2", "o1", 1000, true),
        // A former occupant who only paid: no charge of theirs on the unit.
        payment("p3", "f1", 50),
      ];
      return where.personId ? rows.filter((r) => r.personId === where.personId) : rows;
    });
  });

  it("gives the owner everything not booked to the current renter", async () => {
    const result = await getShopBalance(
      { shopId: "s1" } as never,
      { id: "admin", role: "ADMIN" } as never
    );

    expect(result.renterChargeList.map((r) => r.id)).toEqual(["c1"]);
    expect(result.ownerChargeList.map((r) => r.id)).toEqual(["c2", "c3"]);
    expect(result.renterPaymentList).toEqual([
      { id: "p1", amount: 100, title: "", date: expect.any(Date), proprietor: false, bankTransactionId: undefined },
    ]);
    expect(result.ownerPaymentList.map((r) => r.id)).toEqual(["p2", "p3"]);
    expect(result.shopBalance).toMatchObject({
      totalCharge: 1800,
      totalPayment: 1150,
      balance: 650,
      totalChargeMonthly: 800,
      totalChargeYearly: 1000,
      totalPaymentMonthly: 150,
      totalPaymentYearly: 1000,
    });
    expect(result.personsBalance?.map((p) => [p.personId, p.balance])).toEqual([
      ["r1", 200],
      ["r0", 500],
      ["o1", 0],
      ["f1", -50],
    ]);
    // The per-person rows add up to the unit.
    expect(
      result.personsBalance!.reduce((sum, p) => sum + p.balance, 0)
    ).toBe(result.shopBalance!.balance);
    expect(result.lastBankTransactionDate).toBe(lastBank);
  });

  it("refuses someone who neither owns nor rents the unit", async () => {
    await expect(
      getShopBalance({ shopId: "s1" } as never, { id: "x", role: "USER" } as never)
    ).rejects.toThrow();
  });
});
