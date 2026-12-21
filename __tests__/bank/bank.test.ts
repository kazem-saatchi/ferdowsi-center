import { getBankTransactions } from "@/app/api/actions/bank/getBankTransactions";
import { getBankCardTransfer } from "@/app/api/actions/bank/getBankCardTransfer";
import { getBankFailedCardTransfer } from "@/app/api/actions/bank/getBankFailedCardTransfer";
import { getBankIncomeTransfer } from "@/app/api/actions/bank/getBankIncomeTransfer";
import { getTransactionData } from "@/app/api/actions/bank/getTransactionData";
import setRegisterAbleAction from "@/app/api/actions/bank/setRegisterAbleAction";
import addCost from "@/app/api/actions/cost-income/addCost";
import addCostFromBank from "@/app/api/actions/cost-income/addCostFromBank";
import getAllCosts from "@/app/api/actions/cost-income/getAllCosts";
import addIncome from "@/app/api/actions/cost-income/addIncome";
import allIncomes from "@/app/api/actions/cost-income/allIncome";
import { db } from "@/lib/db";
import { buildBankTransactionWhere } from "@/utils/bankTransactionFilters";
import { errorMSG } from "@/utils/messages";

jest.mock("@/lib/db", () => {
  const model = () => ({
    findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), count: jest.fn(),
    create: jest.fn(), update: jest.fn(), updateMany: jest.fn(),
  });
  return { db: { bankTransaction: model(), cost: model(), income: model(), $transaction: jest.fn() } };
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

type M = Record<string, jest.Mock>;
const mock = db as unknown as Record<string, M> & { $transaction: jest.Mock };

const row = (id: string, extra = {}) => ({
  id, amount: BigInt(5_000_000_000), balance: BigInt(9_000_000_000), type: "INCOME", registerAble: true, ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "log").mockImplementation(() => {});
  mock.$transaction.mockImplementation(async (arg: unknown) =>
    Array.isArray(arg) ? Promise.all(arg) : (arg as (tx: unknown) => unknown)(mock)
  );
  mock.bankTransaction.findMany.mockResolvedValue([row("b1")]);
  mock.bankTransaction.count.mockResolvedValue(250);
});

describe("getBankTransactions", () => {
  it("pages the filtered statement, at most 100 rows a page, with amounts as numbers", async () => {
    const filters = { type: "PAYMENT" as const, registered: false, search: "123" };

    const result = await getBankTransactions({ page: 3, limit: 500, sortBy: "amount", sortOrder: "asc", ...filters });

    expect(result.data).toEqual({
      data: [{ ...row("b1"), amount: 5_000_000_000, balance: 9_000_000_000 }],
      totalCount: 250, totalPages: 3, currentPage: 3,
    });
    const where = buildBankTransactionWhere(filters);
    expect(mock.bankTransaction.findMany).toHaveBeenCalledWith({ skip: 200, take: 100, orderBy: { amount: "asc" }, where });
    expect(mock.bankTransaction.count).toHaveBeenCalledWith({ where });
  });

  it("defaults to 10 rows by date, newest first", async () => {
    await getBankTransactions();
    expect(mock.bankTransaction.findMany.mock.calls[0][0]).toMatchObject({ skip: 0, take: 10, orderBy: { date: "desc" } });
  });

  it.each([
    [{ page: 0 }, "شماره صفحه نامعتبر است."],
    [{ page: -1 }, "شماره صفحه نامعتبر است."],
    [{ page: 1.5 }, "شماره صفحه نامعتبر است."],
    [{ limit: 0 }, "تعداد ردیف در صفحه نامعتبر است."],
    [{ limit: NaN }, "تعداد ردیف در صفحه نامعتبر است."],
  ])("refuses paging %p", async (paging, message) => {
    expect(await getBankTransactions(paging)).toEqual({ success: false, message });
    expect(mock.bankTransaction.findMany).not.toHaveBeenCalled();
  });

  it("turns a database error into a message", async () => {
    mock.bankTransaction.count.mockRejectedValue(new Error("boom"));
    expect(await getBankTransactions()).toEqual({ success: false, message: "دریافت تراکنش‌های بانکی انجام نشد." });
  });
});

describe("the unregistered lists", () => {
  const open = { registered: false, registerAble: true };
  const card = { recieverAccount: { not: null }, senderAccount: { not: null } };

  it.each([
    ["card transfers", getBankCardTransfer, { ...card, ...open, type: "INCOME" }],
    ["failed card transfers", getBankFailedCardTransfer, { ...card, ...open, type: "PAYMENT" }],
    ["other deposits", getBankIncomeTransfer, { recieverAccount: null, senderAccount: null, ...open, type: "INCOME" }],
  ])("lists %s, counting the same rows it pages", async (_label, action, where) => {
    const result = await action({ page: 2, limit: 20 });

    expect(result.data).toEqual({
      data: [{ ...row("b1"), amount: 5_000_000_000, balance: 9_000_000_000 }],
      totalCount: 250, totalPages: 13, currentPage: 2,
    });
    expect(mock.bankTransaction.findMany).toHaveBeenCalledWith({ skip: 20, take: 20, orderBy: { date: "desc" }, where });
    expect(mock.bankTransaction.count).toHaveBeenCalledWith({ where });
  });

  it("defaults to 100 rows a page", async () => {
    await getBankCardTransfer();
    expect(mock.bankTransaction.findMany.mock.calls[0][0]).toMatchObject({ skip: 0, take: 100 });
  });

  it("caps a page at 100 rows", async () => {
    const result = await getBankFailedCardTransfer({ page: 2, limit: 5000 });
    expect(mock.bankTransaction.findMany.mock.calls[0][0]).toMatchObject({ skip: 100, take: 100 });
    expect(result.data).toMatchObject({ totalPages: 3 });
  });

  it.each([
    [{ page: 0 }, "شماره صفحه نامعتبر است."],
    [{ page: NaN }, "شماره صفحه نامعتبر است."],
    [{ limit: 0 }, "تعداد ردیف در صفحه نامعتبر است."],
    [{ limit: -10 }, "تعداد ردیف در صفحه نامعتبر است."],
  ])("refuses paging %p", async (paging, message) => {
    expect(await getBankIncomeTransfer(paging)).toEqual({ success: false, message });
    expect(mock.bankTransaction.findMany).not.toHaveBeenCalled();
  });

  it.each([
    [getBankCardTransfer, "دریافت تراکنش‌های بانکی انجام نشد."],
    [getBankFailedCardTransfer, "دریافت تراکنش‌های ناموفق انجام نشد."],
    [getBankIncomeTransfer, "دریافت تراکنش‌های بانکی انجام نشد."],
  ])("turns a database error into a message", async (action, message) => {
    mock.bankTransaction.findMany.mockRejectedValue(new Error("boom"));
    expect(await action({})).toEqual({ success: false, message });
  });
});

describe("one bank row", () => {
  it("returns it as stored", async () => {
    mock.bankTransaction.findUnique.mockResolvedValue(row("b1"));
    expect((await getTransactionData("b1")).data).toEqual(row("b1"));
    expect(mock.bankTransaction.findUnique).toHaveBeenCalledWith({ where: { id: "b1" } });
  });

  it("takes a row off the lists", async () => {
    mock.bankTransaction.updateMany.mockResolvedValue({ count: 1 });

    expect((await setRegisterAbleAction("b1")).data).toEqual({ success: true, message: "با موفقیت حذف شد" });
    expect(mock.bankTransaction.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", registerAble: true }, data: { registerAble: false },
    });
  });

  it("leaves a row that is already off the lists off them", async () => {
    mock.bankTransaction.findUnique.mockResolvedValue(row("b1", { registerAble: false }));
    mock.bankTransaction.updateMany.mockResolvedValue({ count: 0 });

    expect((await setRegisterAbleAction("b1")).data).toEqual({ success: true, message: "این تراکنش قبلاً از لیست حذف شده بود" });
    expect(mock.bankTransaction.update).not.toHaveBeenCalled();
  });

  it("reports an unknown row", async () => {
    mock.bankTransaction.updateMany.mockResolvedValue({ count: 0 });
    mock.bankTransaction.findUnique.mockResolvedValue(null);
    expect((await setRegisterAbleAction("b1")).data).toEqual({ success: false, message: "تراکنش یافت نشد" });
  });
});

describe("costs and income", () => {
  const cost = {
    title: "برق", amount: 1_000_000, date: new Date("2025-06-01T00:00:00Z"), description: "قبض",
    category: Object.values(jest.requireActual("@prisma/client").CostCategory)[0] as string,
    billImage: "", proprietor: true,
  };

  beforeEach(() => {
    mock.cost.create.mockImplementation(async ({ data }) => ({ id: "c1", ...data }));
    mock.income.create.mockImplementation(async ({ data }) => ({ id: "i1", ...data }));
    mock.bankTransaction.updateMany.mockResolvedValue({ count: 1 });
  });

  it("adds a cost by hand", async () => {
    expect((await addCost(cost)).data).toEqual({ costId: "c1", message: expect.any(String) });
    expect(mock.cost.create).toHaveBeenCalledWith({ data: cost });
  });

  const { amount: _typed, ...fromBank } = cost;
  const withdrawal = (extra = {}) => ({ amount: BigInt(1_000_000), type: "PAYMENT", registered: false, ...extra });

  it("adds a cost from a bank row at the row's own amount and claims the row", async () => {
    mock.bankTransaction.findUnique.mockResolvedValue(withdrawal());
    // A browser that still sends an amount does not get to choose it.
    const result = await addCostFromBank({ ...fromBank, amount: 1, bankTransactionId: "b1" } as never);

    expect(result.data).toEqual({ costId: "c1", message: expect.any(String) });
    expect(mock.cost.create).toHaveBeenCalledWith({ data: { ...cost, bankTransactionId: "b1" } });
    expect(mock.bankTransaction.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", registered: false },
      data: { registered: true, referenceId: "c1", referenceType: "COST", category: cost.category },
    });
  });

  it.each([
    ["an unknown row", null, errorMSG.bankTxNotFound],
    ["a deposit", withdrawal({ type: "INCOME" }), errorMSG.costNeedsWithdrawal],
    ["a row already registered", withdrawal({ registered: true }), errorMSG.txAlreadyExist],
    ["an amount too large for a cost", withdrawal({ amount: BigInt(2_147_483_648) }), errorMSG.costAmountTooLarge],
  ])("refuses %s", async (_label, bankRow, message) => {
    mock.bankTransaction.findUnique.mockResolvedValue(bankRow);
    expect(await addCostFromBank({ ...fromBank, bankTransactionId: "b1" })).toEqual({ success: false, message });
    expect(mock.cost.create).not.toHaveBeenCalled();
  });

  it("fails when another registration claimed the row first", async () => {
    mock.bankTransaction.findUnique.mockResolvedValue(withdrawal());
    mock.bankTransaction.updateMany.mockResolvedValue({ count: 0 });
    expect(await addCostFromBank({ ...fromBank, bankTransactionId: "b1" })).toEqual({ success: false, message: errorMSG.txAlreadyExist });
  });

  it("lists costs and income newest first", async () => {
    mock.cost.findMany.mockResolvedValue([{ id: "c1" }]);
    mock.income.findMany.mockResolvedValue([{ id: "i1" }]);

    expect((await getAllCosts()).data).toEqual({ costsList: [{ id: "c1" }], message: expect.any(String) });
    expect(mock.cost.findMany).toHaveBeenCalledWith({ where: {}, orderBy: { date: "desc" } });
    expect((await allIncomes()).data).toEqual({ incomesList: [{ id: "i1" }], message: expect.any(String) });
    expect(mock.income.findMany).toHaveBeenCalledWith({ orderBy: { date: "desc" } });
  });

  it("adds income by hand", async () => {
    const income = { title: "اجاره", amount: 5, date: cost.date, description: "", billImage: "", proprietor: false, name: "شرکت" };
    expect((await addIncome(income)).data).toEqual({ incomeId: "i1", message: expect.any(String) });
    expect(mock.income.create).toHaveBeenCalledWith({ data: income });
  });
});
