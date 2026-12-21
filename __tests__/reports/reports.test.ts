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
    mock.bankTransaction.groupBy.mockResolvedValue([
      { bankAccountNumber: "2504-101", accountType: "BUSINESS", _max: { date: new Date("2026-12-16T00:00:00Z") } },
      { bankAccountNumber: "2504-306", accountType: "PROPRIETOR", _max: { date: new Date("2026-12-17T00:00:00Z") } },
    ]);
    // Each account's newest day, rows in no particular order: the chain
    // 900 → +100 → 1000 → −200 → 800 → +50 → 850 closes on 850.
    const at = (s: number) => new Date(2026, 0, 1, 0, 0, s);
    mock.bankTransaction.findMany.mockImplementation(async ({ where }) =>
      where.bankAccountNumber === "2504-101"
        ? [{ amount: BigInt(70), balance: BigInt(990_669_470), type: "INCOME", createdAt: at(1) }]
        : [
            { amount: BigInt(200), balance: BigInt(800), type: "PAYMENT", createdAt: at(3) },
            { amount: BigInt(50), balance: BigInt(850), type: "INCOME", createdAt: at(1) },
            { amount: BigInt(100), balance: BigInt(1000), type: "INCOME", createdAt: at(2) },
          ]
    );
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
      bank: {
        lastTransactionDate: new Date("2026-12-17T00:00:00Z"),
        accounts: [
          { accountNumber: "2504-101", accountType: "BUSINESS", date: new Date("2026-12-16T00:00:00Z"), balance: 990_669_470 },
          { accountNumber: "2504-306", accountType: "PROPRIETOR", date: new Date("2026-12-17T00:00:00Z"), balance: 850 },
        ],
        pendingCardTransfers: 7,
      },
      balances: {
        monthly: { unitCount: 3, debtorCount: 1, debtTotal: 200, creditorCount: 1, creditTotal: 50, net: -150, chargeTotal: 400, paymentTotal: 250 },
        proprietor: { unitCount: 3, debtorCount: 2, debtTotal: 1500, creditorCount: 0, creditTotal: 0, net: -1500, chargeTotal: 1500, paymentTotal: 0 },
        // The rent page's units only: the kiosk's proprietor debt is already in
        // the proprietor card above.
        rent: { unitCount: 1, debtorCount: 0, debtTotal: 0, creditorCount: 0, creditTotal: 0, net: 0, chargeTotal: 200, paymentTotal: 200 },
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

  it("reads each account's newest day", async () => {
    await findAdminDashboard();
    expect(mock.bankTransaction.findMany).toHaveBeenCalledWith({
      where: { bankAccountNumber: "2504-306", date: new Date("2026-12-17T00:00:00Z") },
      select: { amount: true, balance: true, type: true, createdAt: true },
    });
  });

  it("shows no bank figures before the first import", async () => {
    mock.bankTransaction.groupBy.mockResolvedValue([]);
    expect((await findAdminDashboard()).data?.bank).toEqual({ lastTransactionDate: null, accounts: [], pendingCardTransfers: 7 });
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

describe("an account's closing balance", () => {
  const row = (type: "INCOME" | "PAYMENT", amount: number, balance: number, createdSecond = 0) => ({
    type, amount: BigInt(amount), balance: BigInt(balance), createdAt: new Date(2026, 0, 1, 0, 0, createdSecond),
  });

  it("follows the chain, whatever order the rows come in", () => {
    const { closingBalance } = jest.requireActual("@/server/reports/dashboard");
    // 50 → +50 → 100 → −30 → 70 → −10 → 60
    expect(closingBalance([row("PAYMENT", 30, 70), row("PAYMENT", 10, 60), row("INCOME", 50, 100)])).toBe(BigInt(60));
  });

  it("falls back to the latest-imported row when the chain has a gap", () => {
    const { closingBalance } = jest.requireActual("@/server/reports/dashboard");
    expect(closingBalance([row("INCOME", 5, 500, 2), row("INCOME", 5, 900, 1)])).toBe(BigInt(500));
  });

  it("is nothing for no rows", () => {
    const { closingBalance } = jest.requireActual("@/server/reports/dashboard");
    expect(closingBalance([])).toBeNull();
  });
});
