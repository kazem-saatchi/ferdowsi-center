import { importBankStatement, importNetBankStatement } from "@/server/imports/bank";
import { importProprietorCharges } from "@/server/imports/proprietorCharges";
import { importKiosks, importPersonsAndShops } from "@/server/imports/initialData";
import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";

jest.mock("@/lib/db", () => ({
  db: {
    $transaction: jest.fn(),
    bankTransaction: { createMany: jest.fn(), create: jest.fn() },
    operation: { create: jest.fn() },
    shop: { findUnique: jest.fn(), findMany: jest.fn() },
    charge: { create: jest.fn() },
    person: { findUnique: jest.fn(), create: jest.fn() },
  },
}));
jest.mock("@/utils/hashPassword", () => ({
  hashPassword: jest.fn(async (p: string) => `hashed:${p}`),
}));

const tx = {
  bankTransaction: { findFirst: jest.fn(), create: jest.fn() },
  person: { findUnique: jest.fn(), create: jest.fn() },
  shop: { findUnique: jest.fn(), create: jest.fn() },
  charge: { create: jest.fn() },
  shopHistory: { createMany: jest.fn() },
};

const CARD_A = "6037990000001111";
const CARD_B = "6219860000002222";

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "error").mockImplementation(() => {});
  (db.$transaction as jest.Mock).mockImplementation(async (fn) => fn(tx));
  (db.operation.create as jest.Mock).mockImplementation(async ({ data }) => ({ id: "op-1", ...data }));
  tx.person.create.mockImplementation(async ({ data }) => ({ id: `p-${data.IdNumber}`, ...data }));
  tx.shop.create.mockImplementation(async ({ data }) => ({ id: `s-${data.plaque}`, renterId: null, renterName: null, ...data }));
});

const statementRow = (over: Record<string, unknown> = {}) => ({
  date: "2025-08-05",
  description: `انتقال از ${CARD_A} به ${CARD_B}`,
  transactionId: "778899",
  inputAmount: 2_500_000,
  outputAmount: 0,
  balanceAmount: 90_000_000,
  branch: 12,
  ...over,
});

describe("importBankStatement (original format)", () => {
  it("reads income, its two cards, and skips a row already held", async () => {
    tx.bankTransaction.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "held" })
      .mockResolvedValueOnce(null);

    const result = await importBankStatement("MONTHLY" as never, "0101", [
      statementRow(),
      statementRow({ transactionId: "dup" }),
      statementRow({ inputAmount: 0, outputAmount: 400_000 }),
    ] as never);

    expect(result).toEqual({
      addedShops: 2,
      failedShops: 1,
      processed: 3,
      message: "Chunk processed: 2 added, 1 failed out of 3.",
    });
    expect(tx.bankTransaction.create.mock.calls[0][0].data).toMatchObject({
      amount: 2_500_000,
      type: "INCOME",
      senderAccount: CARD_A,
      recieverAccount: CARD_B,
      bankAccountNumber: "0101",
    });
    // Money going out names no shop card, even when the text has two.
    expect(tx.bankTransaction.create.mock.calls[1][0].data).toMatchObject({
      amount: 400_000,
      type: "PAYMENT",
      senderAccount: null,
      recieverAccount: null,
    });
  });

  it("requires the account number", async () => {
    await expect(importBankStatement("MONTHLY" as never, "", [])).rejects.toThrow(
      "شماره حساب بانک الزامی هست"
    );
  });
});

describe("importNetBankStatement", () => {
  const netRow = (over: Record<string, unknown> = {}) =>
    statementRow({ bankRecieptId: "R1", chequeNumber: null, ...over });

  it("writes the chunk in one call and counts the rest as already held", async () => {
    (db.bankTransaction.createMany as jest.Mock).mockResolvedValue({ count: 1 });

    const result = await importNetBankStatement("MONTHLY" as never, "0101", [
      netRow(),
      netRow({ transactionId: "2" }),
    ] as never);

    expect(result).toMatchObject({
      addedShops: 1,
      skipped: 1,
      failedShops: 0,
      processed: 2,
      message: "1 ثبت شد، 1 تکراری از 2 ردیف.",
    });
    const [rows] = (db.bankTransaction.createMany as jest.Mock).mock.calls[0];
    expect(rows.skipDuplicates).toBe(true);
    expect(rows.data[0]).toMatchObject({
      type: "INCOME",
      senderAccount: CARD_A,
      recieverAccount: CARD_B,
      bankRecieptId: "R1",
      rowHash: expect.any(String),
    });
  });

  it("falls back to one row at a time and names the bad row", async () => {
    (db.bankTransaction.createMany as jest.Mock).mockRejectedValue(new Error("batch"));
    (db.bankTransaction.create as jest.Mock)
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "6" })
      )
      .mockRejectedValueOnce(new Error('value "3000000000" is out of range for type integer'));

    const result = await importNetBankStatement("MONTHLY" as never, "0101", [
      netRow(),
      netRow({ transactionId: "2" }),
      netRow({ transactionId: "3", inputAmount: 3_000_000_000 }),
    ] as never);

    expect(result).toMatchObject({ addedShops: 1, skipped: 1, failedShops: 1 });
    expect(result.failures).toEqual([
      {
        reference: "2025-08-05 / R1 / 3000000000",
        reason: "مبلغ یا مانده بزرگ‌تر از حد مجاز ستون عددی است (سرریز عددی).",
      },
    ]);
    expect(result.message).toBe("1 ثبت شد، 1 تکراری، 1 ناموفق از 3 ردیف.");
  });
});

describe("importProprietorCharges", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    plaque: 101,
    amount: 5_000_000,
    title: "شارژ مالکانه سال 1404",
    date: "2025-03-21T00:00:00.000Z",
    description: "",
    ...over,
  });
  const owner = { id: "s1", plaque: 101, ownerId: "o1", ownerName: "مالک" };
  const opTx = {
    operation: { create: jest.fn(), findFirst: jest.fn() },
    charge: { createMany: jest.fn() },
  };

  beforeEach(() => {
    (db.$transaction as jest.Mock).mockImplementation(async (fn) => fn(opTx));
    (db.shop.findMany as jest.Mock).mockResolvedValue([owner]);
    opTx.operation.create.mockReset().mockImplementation(async ({ data }) => ({ id: "op-1", ...data }));
    opTx.operation.findFirst.mockReset();
    opTx.charge.createMany.mockReset();
  });

  it("charges each unit's owner and creates the upload's operation once", async () => {
    const result = await importProprietorCharges([
      row(),
      row({ plaque: 999 }),
      row({ title: "" }),
      row({ amount: 1000.5 }),
      row({ amount: 3_000_000_000 }),
    ]);

    expect(result).toEqual({
      addedShops: 1,
      failedShops: 4,
      processed: 5,
      operationId: "op-1",
      message: "Chunk processed: 1 added, 4 failed out of 5.",
    });
    expect(opTx.operation.create).toHaveBeenCalledTimes(1);
    expect(opTx.charge.createMany.mock.calls[0][0].data).toEqual([
      expect.objectContaining({
        amount: 5_000_000,
        personId: "o1",
        proprietor: true,
        operationId: "op-1",
        operationName: "شارژ مالکانه سال 1404",
        daysCount: 0,
      }),
    ]);
  });

  it("puts a later chunk into the operation the first one created", async () => {
    opTx.operation.findFirst.mockResolvedValue({ id: "op-1", title: "شارژ مالکانه سال 1404" });

    const result = await importProprietorCharges([row()], "op-1");

    expect(opTx.operation.create).not.toHaveBeenCalled();
    expect(opTx.operation.findFirst).toHaveBeenCalledWith({
      where: { id: "op-1", deleted: false },
    });
    expect(opTx.charge.createMany.mock.calls[0][0].data[0].operationId).toBe("op-1");
    expect(result.operationId).toBe("op-1");
  });

  it("creates no operation for a chunk that writes nothing", async () => {
    const result = await importProprietorCharges([row({ plaque: 999 })]);

    expect(result).toMatchObject({ addedShops: 0, failedShops: 1, operationId: undefined });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("stops if the upload's operation was deleted meanwhile", async () => {
    opTx.operation.findFirst.mockResolvedValue(null);

    await expect(importProprietorCharges([row()], "op-gone")).rejects.toThrow(
      "عملیات این بارگذاری حذف شده است"
    );
    expect(opTx.charge.createMany).not.toHaveBeenCalled();
  });
});

describe("importPersonsAndShops", () => {
  const row = {
    plaque: 101, area: 20, floor: 1, type: "STORE",
    ownerIdNumber: "111", ownerFirstName: "علی", ownerLastName: "رضایی", ownerPhoneOne: "0912",
    renterIdNumber: "222", renterFirstName: "سارا", renterLastName: "احمدی", renterPhoneOne: "0935",
    ownerBalance: 100, renterBalance: 200, ownershipBalance: 300,
    bankCardMonthly: CARD_A, bankCardYearly: CARD_B,
  };

  it("creates the people, the unit, three opening balances and its history", async () => {
    tx.person.findUnique.mockResolvedValue(null);
    tx.shop.findUnique.mockResolvedValue(null);
    tx.shop.create.mockImplementation(async ({ data }) => ({ id: "s1", ...data }));

    const result = await importPersonsAndShops([row] as never);

    expect(result.addedShops).toBe(1);
    expect(tx.person.create.mock.calls.map(([a]) => [a.data.IdNumber, a.data.password])).toEqual([
      ["111", "hashed:0912"],
      ["222", "hashed:0935"],
    ]);
    expect(tx.charge.create.mock.calls.map(([a]) => [a.data.personId, a.data.amount, a.data.proprietor, a.data.title])).toEqual([
      ["p-111", 100, false, "بدهی قبلی"],
      ["p-222", 200, false, "بدهی قبلی"],
      ["p-111", 300, true, "بدهی قبلی مالکانه"],
    ]);
    expect(tx.shopHistory.createMany.mock.calls[0][0].data.map((h: { type: string }) => h.type)).toEqual([
      "Ownership",
      "ActiveByRenter",
    ]);
  });

  it("rolls a failed row back instead of keeping the people it created", async () => {
    // A real transaction rolls back only when its callback throws.
    let committed = 0;
    let rolledBack = 0;
    (db.$transaction as jest.Mock).mockImplementation(async (fn) => {
      try {
        const value = await fn(tx);
        committed++;
        return value;
      } catch (error) {
        rolledBack++;
        throw error;
      }
    });
    tx.person.findUnique.mockResolvedValue(null);
    tx.shop.findUnique.mockResolvedValue(null);
    tx.shop.create.mockImplementation(async ({ data }) => ({ id: "s1", ...data }));
    tx.charge.create.mockRejectedValueOnce(new TypeError("bad row"));

    const result = await importPersonsAndShops([row, { ...row, plaque: 102 }] as never);

    expect(tx.person.create).toHaveBeenCalled(); // written, then rolled back
    expect(rolledBack).toBe(1);
    expect(committed).toBe(1);
    expect(result).toMatchObject({ addedShops: 1, failedShops: 1, processed: 2 });
  });

  it("skips a plaque that already exists", async () => {
    tx.person.findUnique.mockResolvedValue({ id: "p-111", firstName: "a", lastName: "b" });
    tx.shop.findUnique.mockResolvedValue({ id: "s1" });

    const result = await importPersonsAndShops([row] as never);

    expect(result).toMatchObject({ addedShops: 0, failedShops: 1 });
    expect(tx.shop.create).not.toHaveBeenCalled();
  });
});

describe("importKiosks", () => {
  const row = {
    isActive: true, plaque: 3030, area: 2, floor: 0, type: "BOARD",
    renterPhoneOne: "0935", renterIdNumber: "222", renterFirstName: "سارا", renterLastName: null,
    renterAddress: null, renterRentBalance: 700, renterChargeBalance: null,
    rentAmount: 1000, chargeAmount: null, bankCardMonthly: null, bankCardYearly: CARD_B,
  };

  beforeEach(() => {
    (db.person.findUnique as jest.Mock).mockResolvedValue({
      id: "complex", firstName: "مجتمع فردوسی", lastName: "آبادگران",
    });
    tx.shop.findUnique.mockResolvedValue(null);
    tx.person.findUnique.mockResolvedValue(null);
  });

  it("rents a unit owned by the complex, with rent and monthly opening balances", async () => {
    const result = await importKiosks([row] as never);

    expect(result.addedShops).toBe(1);
    expect(tx.shop.create.mock.calls[0][0].data).toMatchObject({
      ownerId: "complex",
      renterId: "p-222",
      renterName: "سارا ",
      bankCardMonthly: "",
      RentAmount: 1000,
      ChargeAmount: 0,
    });
    expect(tx.charge.create.mock.calls.map(([a]) => [a.data.amount, a.data.proprietor, a.data.description])).toEqual([
      [700, true, "بدهی قبلی اجاره"],
      [0, false, "این مبلغ از سیستم حسابداری قبلی وارد شده است."],
    ]);
  });

  it("rolls back a row that fails after creating its renter", async () => {
    let rolledBack = 0;
    (db.$transaction as jest.Mock).mockImplementation(async (fn) => {
      try {
        return await fn(tx);
      } catch (error) {
        rolledBack++;
        throw error;
      }
    });
    tx.shop.create.mockRejectedValueOnce(new TypeError("bad row"));

    const result = await importKiosks([row] as never);

    expect(tx.person.create).toHaveBeenCalled();
    expect(rolledBack).toBe(1);
    expect(result).toMatchObject({ addedShops: 0, failedShops: 1 });
  });

  it("creates the complex's account with a password nobody can guess", async () => {
    (db.person.findUnique as jest.Mock).mockResolvedValue(null);
    (db.person.create as jest.Mock).mockImplementation(async ({ data }) => ({ id: "complex", ...data }));
    const { hashPassword } = jest.requireMock("@/utils/hashPassword");

    await importKiosks([]);
    await importKiosks([]);

    const passwords = (hashPassword as jest.Mock).mock.calls.map(([p]) => p);
    expect(passwords).toHaveLength(2);
    expect(passwords[0]).not.toBe("0000000000");
    expect(passwords[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(passwords[1]).not.toBe(passwords[0]);
    expect((db.person.create as jest.Mock).mock.calls[0][0].data).toMatchObject({
      IdNumber: "0000000000",
      firstName: "مجتمع فردوسی",
    });
  });

  it("creates an inactive unit on its own, with the vacant history", async () => {
    const result = await importKiosks([
      { ...row, isActive: false, renterPhoneOne: null, renterIdNumber: null },
    ] as never);

    expect(result.addedShops).toBe(1);
    expect(tx.shop.create.mock.calls[0][0].data).toMatchObject({ isActive: false, ownerId: "complex" });
    expect(tx.charge.create).not.toHaveBeenCalled();
    expect(tx.shopHistory.createMany.mock.calls[0][0].data[1]).toMatchObject({
      type: "InActive",
      personId: "complex",
    });
  });
});
