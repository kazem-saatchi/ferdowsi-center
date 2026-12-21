import deleteChargesByOperation from "@/app/api/actions/operation/deleteChargesByOperation";
import getAllOperations from "@/app/api/actions/operation/getAllOperations";
import { db } from "@/lib/db";

jest.mock("@/lib/db", () => ({
  db: { $transaction: jest.fn(), operation: { findMany: jest.fn() } },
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
  operation: { update: jest.fn() },
};

beforeEach(() => {
  jest.clearAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(
    async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)
  );
  tx.charge.findMany.mockResolvedValue([]);
});

describe("getAllOperations", () => {
  it("lists every operation, newest first, deleted ones included", async () => {
    const ops = [{ id: "b", deleted: true }, { id: "a", deleted: false }];
    (db.operation.findMany as jest.Mock).mockResolvedValue(ops);

    expect(await getAllOperations()).toEqual({ success: true, data: { success: true, operations: ops } });
    expect(db.operation.findMany).toHaveBeenCalledWith({ orderBy: { createdAt: "desc" } });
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
    expect(tx.operation.update).toHaveBeenCalledWith({ where: { id: "op-1" }, data: { deleted: true } });
  });

  it("reports a failure inside the transaction instead of success", async () => {
    tx.operation.update.mockRejectedValueOnce(new Error("Record to update not found."));

    expect(await deleteChargesByOperation("missing")).toEqual({
      success: false,
      message: "Record to update not found.",
    });
  });
});
