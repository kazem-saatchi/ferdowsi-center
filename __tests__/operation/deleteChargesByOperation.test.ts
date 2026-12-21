import deleteChargesByOperation from "@/app/api/actions/operation/deleteChargesByOperation";
import { db } from "@/lib/db";

jest.mock("@/lib/db", () => ({ db: { $transaction: jest.fn() } }));

jest.mock("@/utils/handleServerAction", () => ({
  adminWriteAction: (fn: (person: unknown) => unknown) => fn({ id: "admin" }),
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
  tx.operation.updateMany.mockResolvedValue({ count: 1 });
});

describe("deleteChargesByOperation", () => {
  it("releases the bank row a bounced-transfer charge consumed", async () => {
    tx.charge.findMany.mockResolvedValue([
      { id: "charge-1", bankTransactionId: "bank-1" },
    ]);

    const result = await deleteChargesByOperation("op-1");

    expect(result).toMatchObject({ success: true });
    expect(tx.charge.deleteMany).toHaveBeenCalledWith({
      where: { operationId: "op-1" },
    });
    expect(tx.bankTransaction.updateMany).toHaveBeenCalledWith({
      where: { id: "bank-1", referenceId: "charge-1" },
      data: { registered: false, referenceId: null, referenceType: null, category: null },
    });
    expect(tx.operation.updateMany).toHaveBeenCalledWith({
      where: { id: "op-1", deleted: false },
      data: { deleted: true },
    });
  });

  it("touches no bank row for an ordinary charge run", async () => {
    tx.charge.findMany.mockResolvedValue([]);

    await deleteChargesByOperation("op-2");

    expect(tx.charge.deleteMany).toHaveBeenCalled();
    expect(tx.bankTransaction.updateMany).not.toHaveBeenCalled();
  });
});
