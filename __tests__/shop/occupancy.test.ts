import {
  changeShopOwner,
  changeShopRenter,
  changeShopStatus,
  endShopRental,
} from "@/server/shops/occupancy";
import { createShop, updateShopInfo } from "@/server/shops/edit";
import { findShopById } from "@/server/shops/queries";
import { db } from "@/lib/db";
import { errorMSG } from "@/utils/messages";

jest.mock("@/lib/db", () => {
  const m = {
    person: { findUnique: jest.fn() },
    shop: { findUnique: jest.fn(), update: jest.fn(), create: jest.fn() },
    shopHistory: { findFirst: jest.fn(), update: jest.fn(), create: jest.fn(), createMany: jest.fn() },
    charge: { findMany: jest.fn() },
    $transaction: jest.fn(),
  };
  m.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(m));
  return { db: m };
});

const mock = db as unknown as {
  person: { findUnique: jest.Mock };
  shop: { findUnique: jest.Mock; update: jest.Mock; create: jest.Mock };
  shopHistory: { findFirst: jest.Mock; update: jest.Mock; create: jest.Mock; createMany: jest.Mock };
  charge: { findMany: jest.Mock };
  $transaction: jest.Mock;
};

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const unit = { id: "s1", plaque: 101, type: "STORE", ownerId: "o1", ownerName: "مالک قدیم", renterId: null, isActive: true };

/** Open history rows of the unit, by type. */
let open: Record<string, { id: string; type: string; startDate: Date } | undefined>;

/** Every write, in order, as [call, args]. */
const writes = () =>
  [
    ["shop.update", mock.shop.update],
    ["shop.create", mock.shop.create],
    ["history.update", mock.shopHistory.update],
    ["history.create", mock.shopHistory.create],
    ["history.createMany", mock.shopHistory.createMany],
  ]
    .flatMap(([name, fn]) =>
      (fn as jest.Mock).mock.calls.map((args, i) => ({
        order: (fn as jest.Mock).mock.invocationCallOrder[i],
        call: [name, args[0]],
      }))
    )
    .sort((a, b) => a.order - b.order)
    .map((w) => w.call);

beforeEach(() => {
  jest.clearAllMocks();
  open = {};
  mock.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(mock));
  mock.shopHistory.findFirst.mockImplementation(async ({ where }) => {
    const types: string[] = typeof where.type === "string" ? [where.type] : where.type.in;
    return types.map((t) => open[t]).find(Boolean) ?? null;
  });
  mock.person.findUnique.mockImplementation(async ({ where }) => ({ id: where.id, firstName: "نفر", lastName: where.id }));
  mock.shop.findUnique.mockResolvedValue(unit);
  mock.shop.update.mockImplementation(async ({ data }) => ({ ...unit, ...data }));
  mock.shop.create.mockImplementation(async ({ data }) => ({ id: "s-new", ...data }));
  mock.charge.findMany.mockResolvedValue([]);
});

describe("changeShopOwner", () => {
  const change = { shopId: "s1", ownerId: "o2", startDate: "2025-06-01T00:00:00.000Z" };

  it("moves ownership and, on an owner-occupied unit, occupancy too", async () => {
    open = {
      Ownership: { id: "h-own", type: "Ownership", startDate: d("2024-01-01") },
      ActiveByOwner: { id: "h-occ", type: "ActiveByOwner", startDate: d("2024-01-01") },
    };

    const result = await changeShopOwner(change);

    expect(result).toEqual({ message: expect.any(String), ownerName: "نفر o2" });
    expect(writes()).toEqual([
      ["shop.update", { where: { id: "s1" }, data: { ownerId: "o2", ownerName: "نفر o2" } }],
      ["history.update", { where: { id: "h-own" }, data: { endDate: change.startDate, isActive: false } }],
      ["history.create", { data: { shopId: "s1", plaque: 101, personId: "o2", personName: "نفر o2", type: "Ownership", startDate: change.startDate, shopType: "STORE" } }],
      ["history.update", { where: { id: "h-occ" }, data: { endDate: change.startDate, isActive: false } }],
      ["history.create", { data: { shopId: "s1", plaque: 101, personId: "o2", personName: "نفر o2", type: "ActiveByOwner", startDate: change.startDate, shopType: "STORE" } }],
    ]);
  });

  it("leaves a rented unit's renter in place", async () => {
    open = {
      Ownership: { id: "h-own", type: "Ownership", startDate: d("2024-01-01") },
      ActiveByRenter: { id: "h-rent", type: "ActiveByRenter", startDate: d("2024-01-01") },
    };

    await changeShopOwner(change);

    expect(writes().map(([name, args]) => [name, (args as { data: { type?: string } }).data.type])).toEqual([
      ["shop.update", undefined],
      ["history.update", undefined],
      ["history.create", "Ownership"],
    ]);
  });

  it("moves an inactive unit to the new owner and keeps it inactive", async () => {
    open = {
      Ownership: { id: "h-own", type: "Ownership", startDate: d("2024-01-01") },
      InActive: { id: "h-off", type: "InActive", startDate: d("2024-01-01") },
    };

    await changeShopOwner(change);

    expect(writes().slice(3)).toEqual([
      ["history.update", { where: { id: "h-off" }, data: { endDate: change.startDate, isActive: false } }],
      ["history.create", { data: { shopId: "s1", plaque: 101, personId: "o2", personName: "نفر o2", type: "InActive", startDate: change.startDate, isActive: false, shopType: "STORE" } }],
    ]);
  });

  it.each([
    ["a unit with no occupancy period", { Ownership: { id: "h-own", type: "Ownership", startDate: d("2024-01-01") } }, errorMSG.noActiveOwnership],
    ["a date before the owner-occupied period it would close", {
      Ownership: { id: "h-own", type: "Ownership", startDate: d("2024-01-01") },
      ActiveByOwner: { id: "h-occ", type: "ActiveByOwner", startDate: d("2025-07-01") },
    }, errorMSG.invalidEndDate],
    ["a date before the current ownership", {
      Ownership: { id: "h-own", type: "Ownership", startDate: d("2025-07-01") },
      ActiveByOwner: { id: "h-occ", type: "ActiveByOwner", startDate: d("2025-07-01") },
    }, errorMSG.invalidEndDate],
  ])("refuses %s", async (_label, rows, message) => {
    open = rows as typeof open;
    await expect(changeShopOwner(change)).rejects.toThrow(message);
    expect(writes()).toEqual([]);
  });
});

describe("changeShopRenter", () => {
  const change = { shopId: "s1", renterId: "r2", startDate: "2025-06-01T00:00:00.000Z" };

  it("rents an owner-occupied unit and reports charges already billed", async () => {
    open = { ActiveByOwner: { id: "h-occ", type: "ActiveByOwner", startDate: d("2024-01-01") } };
    mock.charge.findMany.mockResolvedValue([
      { operationName: "شارژ تیر", personName: "مالک قدیم", amount: 500, daysCount: 31 },
    ]);

    const result = await changeShopRenter(change);

    expect(result).toEqual({
      message: expect.any(String),
      renterName: "نفر r2",
      chargeWarnings: [{ operationName: "شارژ تیر", personName: "مالک قدیم", amount: 500, daysCount: 31 }],
    });
    expect(writes()).toEqual([
      ["shop.update", { where: { id: "s1" }, data: { renterId: "r2", renterName: "نفر r2" } }],
      ["history.update", { where: { id: "h-occ" }, data: { endDate: change.startDate, isActive: false } }],
      ["history.create", { data: { shopId: "s1", plaque: 101, personId: "r2", personName: "نفر r2", type: "ActiveByRenter", startDate: change.startDate, shopType: "STORE" } }],
    ]);
  });

  it("also reports a charge that began before the start but runs past it", async () => {
    open = { ActiveByOwner: { id: "h-occ", type: "ActiveByOwner", startDate: d("2024-01-01") } };
    const charges = [
      // 1 Khordad, 31 days: ends before the renter's 15 Tir start.
      { date: d("2025-05-22"), operationName: "شارژ خرداد", personName: "مالک", amount: 1, daysCount: 31 },
      // 1 Tir, 31 days: half of it is now the renter's.
      { date: d("2025-06-22"), operationName: "شارژ تیر", personName: "مالک", amount: 2, daysCount: 31 },
      // An opening balance before the start covers no days.
      { date: d("2025-06-01"), operationName: "بدهی قبلی", personName: "مالک", amount: 3, daysCount: 0 },
      { date: d("2025-07-23"), operationName: "شارژ مرداد", personName: "مالک", amount: 4, daysCount: 31 },
    ];
    // Honour the query the way the database would.
    mock.charge.findMany.mockImplementation(async ({ where }) =>
      charges.filter((c) => {
        const clauses = where.OR ?? [{ date: where.date }];
        return clauses.some((w: { date: { gte?: Date; lt?: Date }; daysCount?: { gt: number } }) =>
          (!w.date.gte || c.date >= w.date.gte) &&
          (!w.date.lt || c.date < w.date.lt) &&
          (!w.daysCount || c.daysCount > w.daysCount.gt)
        );
      })
    );

    const result = await changeShopRenter({ ...change, startDate: "2025-07-06T00:00:00.000Z" });

    expect(result.chargeWarnings.map((w) => w.operationName)).toEqual(["شارژ تیر", "شارژ مرداد"]);
    expect(result.chargeWarnings[0]).toEqual({
      operationName: "شارژ تیر", personName: "مالک", amount: 2, daysCount: 31,
    });
  });

  it("replaces a renter", async () => {
    open = { ActiveByRenter: { id: "h-rent", type: "ActiveByRenter", startDate: d("2024-01-01") } };

    await changeShopRenter(change);

    expect(writes().map(([n, a]) => [n, (a as { where?: { id: string } }).where?.id])).toEqual([
      ["shop.update", "s1"],
      ["history.update", "h-rent"],
      ["history.create", undefined],
    ]);
  });

  it("refuses an inactive unit, which must be activated first", async () => {
    open = { InActive: { id: "h-off", type: "InActive", startDate: d("2024-01-01") } };
    await expect(changeShopRenter(change)).rejects.toThrow(errorMSG.shopInactiveCannotRent);
    expect(writes()).toEqual([]);
  });

  it("refuses a start before the owner's period", async () => {
    open = { ActiveByOwner: { id: "h-occ", type: "ActiveByOwner", startDate: d("2025-07-01") } };
    await expect(changeShopRenter(change)).rejects.toThrow(errorMSG.invalidEndDate);
    expect(writes()).toEqual([]);
  });
});

describe("endShopRental", () => {
  it("closes the rental and gives the unit back to the owner", async () => {
    open = { ActiveByRenter: { id: "h-rent", type: "ActiveByRenter", startDate: d("2024-01-01") } };
    const endDate = "2025-06-01T00:00:00.000Z";

    const result = await endShopRental({ shopId: "s1", renterId: "r1", endDate });

    expect(result).toEqual({ message: expect.any(String), shopId: "s1", renterStatus: "Removed" });
    expect(writes()).toEqual([
      ["shop.update", { where: { id: "s1" }, data: { renterId: null, renterName: null } }],
      ["history.update", { where: { id: "h-rent" }, data: { endDate, isActive: false } }],
      ["history.create", { data: { shopId: "s1", plaque: 101, personId: "o1", personName: "مالک قدیم", type: "ActiveByOwner", startDate: endDate, shopType: "STORE" } }],
    ]);
  });

  it("refuses when nobody rents the unit", async () => {
    await expect(
      endShopRental({ shopId: "s1", renterId: "r1", endDate: "2025-06-01T00:00:00.000Z" })
    ).rejects.toThrow(errorMSG.noActiveRental);
  });
});

describe("changeShopStatus", () => {
  const date = "2025-06-01T00:00:00.000Z";

  it("takes a rented unit out of use", async () => {
    mock.shop.findUnique.mockResolvedValue({ ...unit, renterId: "r1" });
    open = { ActiveByRenter: { id: "h-rent", type: "ActiveByRenter", startDate: d("2024-01-01") } };

    await changeShopStatus({ shopId: "s1", newStatus: "INACTIVATE", date });

    expect(writes()).toEqual([
      ["shop.update", { where: { id: "s1" }, data: { isActive: false, renterId: null, renterName: null } }],
      ["history.update", { where: { id: "h-rent" }, data: { endDate: date, isActive: false } }],
      ["history.create", { data: { shopId: "s1", plaque: 101, personId: "o1", personName: "مالک قدیم", type: "InActive", startDate: date, isActive: false, shopType: "STORE" } }],
    ]);
  });

  it("brings an inactive unit back as owner-occupied", async () => {
    open = { InActive: { id: "h-off", type: "InActive", startDate: d("2024-01-01") } };

    await changeShopStatus({ shopId: "s1", newStatus: "ACTIVATE", date });

    expect(writes()[2]).toEqual([
      "history.create",
      { data: { shopId: "s1", plaque: 101, personId: "o1", personName: "مالک قدیم", type: "ActiveByOwner", startDate: date, isActive: true, shopType: "STORE" } },
    ]);
  });

  it("refuses a status the unit is not in", async () => {
    await expect(changeShopStatus({ shopId: "s1", newStatus: "ACTIVATE", date })).rejects.toThrow(
      errorMSG.incorrectStatus
    );
  });
});

describe("every period keeps at least one day", () => {
  const sameDay = "2025-06-01T00:00:00.000Z";
  // Later than the period's start, but still 1 June in Tehran: the date
  // picker sends whatever time of day it holds.
  const sameTehranDay = "2025-06-01T10:00:00.000Z";
  const startsOn = (type: string) => ({ [type]: { id: "h", type, startDate: d("2025-06-01") } });

  it.each([
    ["an owner change", () => changeShopOwner({ shopId: "s1", ownerId: "o2", startDate: sameDay }), { ...startsOn("Ownership"), ActiveByRenter: { id: "h2", type: "ActiveByRenter", startDate: d("2024-01-01") } }],
    ["an owner change into the owner's period", () => changeShopOwner({ shopId: "s1", ownerId: "o2", startDate: sameTehranDay }), { Ownership: { id: "h0", type: "Ownership", startDate: d("2024-01-01") }, ...startsOn("ActiveByOwner") }],
    ["a renter change", () => changeShopRenter({ shopId: "s1", renterId: "r2", startDate: sameDay }), startsOn("ActiveByRenter")],
    ["renting an owner-occupied unit", () => changeShopRenter({ shopId: "s1", renterId: "r2", startDate: sameTehranDay }), startsOn("ActiveByOwner")],
    ["ending a rental", () => endShopRental({ shopId: "s1", renterId: "r1", endDate: sameDay }), startsOn("ActiveByRenter")],
    ["a status change", () => changeShopStatus({ shopId: "s1", newStatus: "ACTIVATE", date: sameTehranDay }), startsOn("InActive")],
  ])("refuses %s on the day the closed period started", async (_label, run, rows) => {
    open = rows as typeof open;
    await expect(run()).rejects.toThrow(errorMSG.invalidEndDate);
    expect(writes()).toEqual([]);
  });

  it("still takes the next day", async () => {
    open = startsOn("ActiveByRenter");
    await endShopRental({ shopId: "s1", renterId: "r1", endDate: "2025-06-02T00:00:00.000Z" });
    expect(writes()).toHaveLength(3);
  });
});

describe("createShop / updateShopInfo / findShopById", () => {
  const shopData = {
    plaque: 101, area: 20, floor: 1, type: "STORE",
    ownerId: "11111111-1111-4111-8111-111111111111", renterId: null,
    bankCardMonthly: "6037990000001111", bankCardYearly: "6219860000002222",
  };

  it("creates a unit with its starting history", async () => {
    mock.shop.findUnique.mockResolvedValue(null);

    const result = await createShop(shopData);

    expect(result).toEqual({ shopId: "s-new", plaque: 101, message: expect.any(String) });
    expect(writes()[1]).toEqual([
      "history.createMany",
      {
        data: [
          { shopId: "s-new", plaque: 101, personId: shopData.ownerId, personName: `نفر ${shopData.ownerId}`, type: "Ownership", startDate: "2024-01-01T00:00:00.000Z", shopType: "STORE" },
          { shopId: "s-new", plaque: 101, personId: shopData.ownerId, personName: `نفر ${shopData.ownerId}`, type: "ActiveByOwner", startDate: "2024-01-01T00:00:00.000Z", shopType: "STORE" },
        ],
      },
    ]);
  });

  it("refuses a plaque that is taken", async () => {
    await expect(createShop(shopData)).rejects.toThrow(errorMSG.duplicatePlaque);
  });

  it("updates a unit's details", async () => {
    const result = await updateShopInfo({ ...shopData, id: "s1", plaque: 102, rentAmount: 5 });

    expect(result).toEqual({ message: expect.any(String), plaque: 102 });
    expect(mock.shop.update.mock.calls[0][0]).toEqual({
      where: { id: "s1" },
      data: {
        plaque: 102, area: 20, floor: 1,
        bankCardMonthly: shopData.bankCardMonthly, bankCardYearly: shopData.bankCardYearly,
        type: "STORE", RentAmount: 5, ChargeAmount: undefined, rentDate: undefined,
      },
    });
  });

  it("shows a unit only to its owner, its renter or staff", async () => {
    await expect(findShopById("s1", { id: "x", role: "USER" } as never)).rejects.toThrow(errorMSG.unauthorized);
    await expect(findShopById("s1", { id: "o1", role: "USER" } as never)).resolves.toMatchObject({ shop: unit });
  });
});
