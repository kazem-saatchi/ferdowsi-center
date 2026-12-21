import findAdminDashboard from "@/app/api/actions/reports/getAdminDashboard";
import { getBankTransactionsForReport } from "@/app/api/actions/reports/getBankTransactionsForReport";
import { db } from "@/lib/db";

jest.mock("@/lib/db", () => {
  const model = () => ({
    findMany: jest.fn(), findFirst: jest.fn(), count: jest.fn(), groupBy: jest.fn(), aggregate: jest.fn(),
  });
  return { db: { shop: model(), charge: model(), payment: model(), person: model(), bankTransaction: model() } };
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
const mock = db as unknown as Record<string, M>;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers().setSystemTime(new Date("2026-12-21T08:00:00Z"));
});
afterEach(() => jest.useRealTimers());

const shop = (id: string, plaque: number, type: string, extra = {}) => ({
  id, plaque, type, isActive: true, ownerName: `owner ${plaque}`, renterName: null, renterId: null, ...extra,
});
const sum = (shopId: string, proprietor: boolean, amount: number | null) => ({ shopId, proprietor, _sum: { amount } });

describe("the admin dashboard", () => {
  beforeEach(() => {
    mock.shop.findMany.mockResolvedValue([
      shop("s1", 101, "STORE", { renterId: "p9", renterName: "renter" }),
      shop("s2", 102, "OFFICE", { isActive: false }),
      shop("s3", 103, "KIOSK"),
      shop("s4", 104, "PARKING"),
    ]);
    mock.charge.groupBy.mockResolvedValue([
      sum("s1", false, 300), sum("s1", true, 1000), sum("s2", false, 100), sum("s3", true, 500), sum("s4", true, 200),
      sum("gone", false, 999),
    ]);
    mock.payment.groupBy.mockResolvedValue([
      sum("s1", false, 100), sum("s2", false, 150), sum("s3", true, null), sum("s4", true, 200),
    ]);
    mock.person.count.mockResolvedValue(42);
    mock.bankTransaction.findFirst.mockResolvedValue({ date: new Date("2026-12-17T00:00:00Z"), balance: BigInt(4_592_125_862) });
    mock.bankTransaction.count.mockResolvedValue(7);
    mock.payment.aggregate.mockResolvedValue({ _sum: { amount: 900 }, _count: { _all: 3 } });
    mock.charge.aggregate.mockResolvedValue({ _sum: { amount: null }, _count: { _all: 0 } });
  });

  it("summarises units, balances, debtors, the bank and the last 30 days", async () => {
    const result = await findAdminDashboard();

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      shops: {
        total: 4, active: 3, rented: 1,
        byType: [{ type: "STORE", count: 1 }, { type: "OFFICE", count: 1 }, { type: "KIOSK", count: 1 }, { type: "PARKING", count: 1 }],
      },
      personCount: 42,
      bank: { lastTransactionDate: new Date("2026-12-17T00:00:00Z"), lastBalance: 4_592_125_862, pendingCardTransfers: 7 },
      balances: {
        monthly: { unitCount: 3, debtorCount: 1, debtTotal: 200, creditorCount: 1, creditTotal: 50, net: -150, chargeTotal: 400, paymentTotal: 250 },
        proprietor: { unitCount: 3, debtorCount: 2, debtTotal: 1500, creditorCount: 0, creditTotal: 0, net: -1500, chargeTotal: 1500, paymentTotal: 0 },
        rent: { unitCount: 2, debtorCount: 1, debtTotal: 500, creditorCount: 0, creditTotal: 0, net: -500, chargeTotal: 700, paymentTotal: 200 },
      },
      topDebtors: [
        { shopId: "s1", plaque: 101, ownerName: "owner 101", renterName: "renter", debt: 1200 },
        { shopId: "s3", plaque: 103, ownerName: "owner 103", renterName: null, debt: 500 },
      ],
      recent: { days: 30, paymentCount: 3, paymentTotal: 900, chargeCount: 0, chargeTotal: 0 },
    });
  });

  it("asks the database for what it summarises", async () => {
    await findAdminDashboard();

    expect(mock.shop.findMany).toHaveBeenCalledWith({
      orderBy: { plaque: "asc" },
      select: { id: true, plaque: true, type: true, isActive: true, ownerName: true, renterName: true, renterId: true },
    });
    expect(mock.charge.groupBy).toHaveBeenCalledWith({ by: ["shopId", "proprietor"], _sum: { amount: true } });
    expect(mock.payment.groupBy).toHaveBeenCalledWith({ by: ["shopId", "proprietor"], _sum: { amount: true } });
    expect(mock.bankTransaction.count).toHaveBeenCalledWith({
      where: { recieverAccount: { not: null }, senderAccount: { not: null }, registered: false, registerAble: true, type: "INCOME" },
    });
    const since = { date: { gte: new Date("2026-11-21T08:00:00Z") } };
    expect(mock.payment.aggregate).toHaveBeenCalledWith({ where: since, _sum: { amount: true }, _count: { _all: true } });
    expect(mock.charge.aggregate).toHaveBeenCalledWith({ where: since, _sum: { amount: true }, _count: { _all: true } });
  });

  it("shows no bank figures before the first import", async () => {
    mock.bankTransaction.findFirst.mockResolvedValue(null);
    expect((await findAdminDashboard()).data?.bank).toEqual({ lastTransactionDate: null, lastBalance: null, pendingCardTransfers: 7 });
  });

  it("turns a database error into a failure", async () => {
    mock.person.count.mockRejectedValue(new Error("boom"));
    expect(await findAdminDashboard()).toEqual({ success: false, message: "boom" });
  });
});

describe("the bank report", () => {
  const start = new Date("2026-10-23T00:00:00Z");
  const end = new Date("2026-11-21T23:59:59.999Z");

  it("returns the month's rows, newest first, with amounts as numbers", async () => {
    const stored = { id: "b1", amount: BigInt(5_000_000_000), balance: BigInt(9_000_000_000), type: "INCOME", category: null, description: "x", date: start };
    mock.bankTransaction.findMany.mockResolvedValue([stored]);

    const result = await getBankTransactionsForReport(start, end);

    expect(result.data).toEqual([{ ...stored, amount: 5_000_000_000, balance: 9_000_000_000 }]);
    expect(mock.bankTransaction.findMany).toHaveBeenCalledWith({
      // Rows taken off the work lists are real deposits and stay in.
      where: { date: { gte: start, lte: end } },
      orderBy: { date: "desc" },
      select: {
        id: true, recieverAccount: true, senderAccount: true, amount: true, balance: true, type: true, category: true,
        description: true, date: true, bankAccountNumber: true, accountType: true, bankReferenceId: true,
        bankRecieptId: true, chequeNumber: true, branch: true,
      },
    });
  });

  it("turns a database error into a failure", async () => {
    mock.bankTransaction.findMany.mockRejectedValue(new Error("boom"));
    expect(await getBankTransactionsForReport(start, end)).toEqual({ success: false, message: "boom" });
  });
});
