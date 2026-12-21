import deleteChargesByOperation from "@/app/api/actions/operation/deleteChargesByOperation";
import getAllOperations from "@/app/api/actions/operation/getAllOperations";
import { db } from "@/lib/db";

jest.mock("@/lib/db", () => ({
  db: { $transaction: jest.fn(), operation: { findMany: jest.fn() }, charge: { groupBy: jest.fn() } },
}));

// Runs the action and wraps its result or error, as the real wrapper does.
const run = async (fn: (person: unknown) => Promise<unknown>) => {
  try {
    return { success: true, data: await fn({ id: "admin", role: "ADMIN" }) };
  } catch (error) {
    return { success: false, message: error instanceof Error ? error.message : "error" };
  }
};
jest.mock("@/utils/handleServerAction", () => ({
  adminWriteAction: (fn: (person: unknown) => Promise<unknown>) => run(fn),
  adminReadAction: (fn: (person: unknown) => Promise<unknown>) => run(fn),
}));

const tx = {
  charge: { findMany: jest.fn(), deleteMany: jest.fn() },
  bankTransaction: { updateMany: jest.fn() },
  operation: { updateMany: jest.fn(), findUnique: jest.fn() },
};

beforeEach(() => {
  jest.clearAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(
    async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)
  );
  tx.charge.findMany.mockResolvedValue([]);
  tx.operation.updateMany.mockResolvedValue({ count: 1 });
});

describe("getAllOperations", () => {
  it("lists every operation, newest first, deleted ones included, with what each holds", async () => {
    (db.operation.findMany as jest.Mock).mockResolvedValue([
      { id: "c", deleted: false },
      { id: "b", deleted: true },
      { id: "a", deleted: false },
    ]);
    (db.charge.groupBy as jest.Mock).mockResolvedValue([
      { operationId: "a", _count: { _all: 25 }, _sum: { amount: 310_000_000 } },
      { operationId: "c", _count: { _all: 1 }, _sum: { amount: 20_000_000 } },
    ]);

    expect(await getAllOperations()).toEqual({
      success: true,
      data: {
        success: true,
        operations: [
          { id: "c", deleted: false, chargeCount: 1, chargeTotal: 20_000_000 },
          // Undone, or emptied by a recalculation: nothing left to remove.
          { id: "b", deleted: true, chargeCount: 0, chargeTotal: 0 },
          { id: "a", deleted: false, chargeCount: 25, chargeTotal: 310_000_000 },
        ],
      },
    });
    expect(db.operation.findMany).toHaveBeenCalledWith({ orderBy: { createdAt: "desc" } });
    expect(db.charge.groupBy).toHaveBeenCalledWith({
      by: ["operationId"], _count: { _all: true }, _sum: { amount: true },
    });
  });
});

describe("deleteChargesByOperation", () => {
  it("deletes the run's charges, releases bounced-transfer rows, and marks it deleted", async () => {
    tx.charge.findMany.mockResolvedValue([
      { id: "c1", bankTransactionId: "b1" },
      { id: "c2", bankTransactionId: "b2" },
    ]);

    const result = await deleteChargesByOperation("op-1");

    expect(result).toEqual({
      success: true,
      data: { success: true, message: "شارژهای ثبت شده با موفقیت حذف شدند" },
    });
    expect(tx.charge.findMany).toHaveBeenCalledWith({
      where: { operationId: "op-1", bankTransactionId: { not: null } },
      select: { id: true, bankTransactionId: true },
    });
    expect(tx.charge.deleteMany).toHaveBeenCalledWith({ where: { operationId: "op-1" } });
    expect(tx.bankTransaction.updateMany.mock.calls).toEqual([
      [{ where: { id: "b1", referenceId: "c1" }, data: { registered: false, referenceId: null, referenceType: null, category: null } }],
      [{ where: { id: "b2", referenceId: "c2" }, data: { registered: false, referenceId: null, referenceType: null, category: null } }],
    ]);
    expect(tx.operation.updateMany).toHaveBeenCalledWith({
      where: { id: "op-1", deleted: false },
      data: { deleted: true },
    });
  });

  it("reports a failure inside the transaction instead of success", async () => {
    tx.charge.deleteMany.mockRejectedValueOnce(new Error("connection lost"));

    expect(await deleteChargesByOperation("op-1")).toEqual({ success: false, message: "connection lost" });
  });

  it("refuses an operation already undone, deleting nothing", async () => {
    tx.operation.updateMany.mockResolvedValue({ count: 0 });
    tx.operation.findUnique.mockResolvedValue({ id: "op-1" });

    expect(await deleteChargesByOperation("op-1")).toEqual({
      success: false,
      message: "این عملیات قبلاً حذف شده است.",
    });
    expect(tx.charge.deleteMany).not.toHaveBeenCalled();
  });

  it("refuses an operation that does not exist, in Persian", async () => {
    tx.operation.updateMany.mockResolvedValue({ count: 0 });
    tx.operation.findUnique.mockResolvedValue(null);

    expect(await deleteChargesByOperation("gone")).toEqual({ success: false, message: "عملیات یافت نشد." });
    expect(tx.charge.deleteMany).not.toHaveBeenCalled();
  });
});
