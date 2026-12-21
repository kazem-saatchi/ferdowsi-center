import { deletePayment } from "@/server/payments/edit";
import { db } from "@/lib/db";
import { errorMSG } from "@/utils/messages";

jest.mock("@/lib/db", () => ({
  db: { $transaction: jest.fn(), payment: { findUnique: jest.fn() } },
}));

const tx = {
  payment: { delete: jest.fn() },
  bankTransaction: { updateMany: jest.fn() },
};

beforeEach(() => {
  jest.clearAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(
    async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)
  );
});

describe("deletePayment", () => {
  it("frees the bank row it used, category included", async () => {
    (db.payment.findUnique as jest.Mock).mockResolvedValue({
      id: "p1", bankTransactionId: "b1", personId: "person", shopId: "shop",
    });

    const result = await deletePayment("p1");

    expect(result).toMatchObject({ success: true, personId: "person", shopId: "shop" });
    expect(tx.payment.delete).toHaveBeenCalledWith({ where: { id: "p1" } });
    expect(tx.bankTransaction.updateMany).toHaveBeenCalledWith({
      where: { id: "b1", referenceId: "p1" },
      // Left in place, the category kept the bank report counting the row
      // under the deleted payment's bucket.
      data: { registered: false, referenceId: null, referenceType: null, category: null },
    });
  });

  it("touches no bank row for a payment entered by hand", async () => {
    (db.payment.findUnique as jest.Mock).mockResolvedValue({
      id: "p2", bankTransactionId: null, personId: "person", shopId: "shop",
    });

    await deletePayment("p2");

    expect(tx.payment.delete).toHaveBeenCalled();
    expect(tx.bankTransaction.updateMany).not.toHaveBeenCalled();
  });

  it("refuses a payment that does not exist", async () => {
    (db.payment.findUnique as jest.Mock).mockResolvedValue(null);

    await expect(deletePayment("gone")).rejects.toThrow(errorMSG.paymentNotFound);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
