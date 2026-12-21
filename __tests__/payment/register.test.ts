import {
  createPayment,
  createPaymentFromBankRow,
  registerBouncedTransfer,
  registerCardTransfer,
} from "@/server/payments/register";
import { errorMSG } from "@/utils/messages";
import { db } from "@/lib/db";
import { claimBankTransaction } from "@/utils/bankRegistration";

jest.mock("@/lib/db", () => ({
  db: {
    bankTransaction: { findUnique: jest.fn() },
    payment: { findFirst: jest.fn(), create: jest.fn() },
    person: { findUnique: jest.fn() },
    shop: { findUnique: jest.fn() },
    charge: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  },
}));

jest.mock("@/utils/bankRegistration", () => ({
  claimBankTransaction: jest.fn(),
}));

const MONTHLY_CARD = "6037990000001111";
const YEARLY_CARD = "6037990000002222";

const shop = {
  id: "shop-1",
  plaque: 101,
  type: "STORE",
  ownerId: "owner-1",
  ownerName: "مالک",
  renterId: "renter-1",
  renterName: "مستاجر",
  bankCardYearly: YEARLY_CARD,
};

const bankRow = (over: Record<string, unknown> = {}) => ({
  id: "bank-1",
  amount: BigInt(2_500_000),
  date: new Date("2025-08-05T00:00:00Z"),
  description: "انتقال کارت به کارت",
  registered: false,
  recieverAccount: MONTHLY_CARD,
  senderAccount: "6219860000009999",
  ...over,
});

/** The transaction client: the shop lookup, the occupancy lookup, and the
 *  writes, recorded so a test can see what was created. */
const tx = {
  shop: { findFirst: jest.fn() },
  shopHistory: { findFirst: jest.fn() },
  payment: { create: jest.fn() },
  operation: { create: jest.fn() },
  charge: { create: jest.fn() },
};

beforeEach(() => {
  jest.clearAllMocks();
  (db.$transaction as jest.Mock).mockImplementation(
    async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx)
  );
  (db.payment.findFirst as jest.Mock).mockResolvedValue(null);
  (db.charge.findFirst as jest.Mock).mockResolvedValue(null);
  tx.shop.findFirst.mockResolvedValue(shop);
  tx.shopHistory.findFirst.mockResolvedValue({
    personId: "renter-1",
    personName: "مستاجر",
  });
  tx.payment.create.mockImplementation(async ({ data }) => ({ id: "pay-1", ...data }));
  tx.operation.create.mockImplementation(async ({ data }) => ({ id: "op-1", ...data }));
  tx.charge.create.mockImplementation(async ({ data }) => ({ id: "charge-1", ...data }));
});

describe("registerCardTransfer", () => {
  it("credits a transfer to the monthly card to the occupant on its date", async () => {
    (db.bankTransaction.findUnique as jest.Mock).mockResolvedValue(bankRow());

    const result = await registerCardTransfer("bank-1");

    expect(result).toEqual({
      success: true,
      message: "ردیف با موفقیت ثبت شد",
      paymentId: "pay-1",
    });
    expect(tx.payment.create.mock.calls[0][0].data).toMatchObject({
      amount: 2_500_000,
      personId: "renter-1",
      proprietor: false,
      bankTransactionId: "bank-1",
    });
    expect(claimBankTransaction).toHaveBeenCalledWith(tx, {
      bankTransactionId: "bank-1",
      referenceId: "pay-1",
      referenceType: "PAYMENT",
      category: "MONTHLY",
    });
  });

  it("puts a transfer to the yearly card in مالکانه, on the owner", async () => {
    (db.bankTransaction.findUnique as jest.Mock).mockResolvedValue(
      bankRow({ recieverAccount: YEARLY_CARD })
    );

    await registerCardTransfer("bank-1");

    expect(tx.payment.create.mock.calls[0][0].data).toMatchObject({
      personId: "owner-1",
      proprietor: true,
    });
    expect((claimBankTransaction as jest.Mock).mock.calls[0][1].category).toBe(
      "YEARLY"
    );
  });

  it.each([
    ["a registered row", bankRow({ registered: true }), "تراکنش قبلا ثبت شده"],
    ["a row without a card", bankRow({ recieverAccount: null }), "اطلاعات کارت بانکی یافت نشد"],
    ["a zero amount", bankRow({ amount: BigInt(0) }), "مبلغ نامتعبر"],
    ["a missing row", null, "تراکنش یافت نشد"],
  ])("refuses %s before writing", async (_label, row, message) => {
    (db.bankTransaction.findUnique as jest.Mock).mockResolvedValue(row);

    const result = await registerCardTransfer("bank-1");

    expect(result).toEqual({ success: false, message });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("refuses a row already linked to a payment", async () => {
    (db.bankTransaction.findUnique as jest.Mock).mockResolvedValue(bankRow());
    (db.payment.findFirst as jest.Mock).mockResolvedValue({ id: "pay-0" });

    const result = await registerCardTransfer("bank-1");

    expect(result).toEqual({ success: false, message: "تراکنش قبلا ثبت شده است" });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it("reports the real reason when no shop owns the card", async () => {
    (db.bankTransaction.findUnique as jest.Mock).mockResolvedValue(bankRow());
    tx.shop.findFirst.mockResolvedValue(null);
    jest.spyOn(console, "error").mockImplementation(() => {});

    const result = await registerCardTransfer("bank-1");

    expect(result).toEqual({
      success: false,
      message: "واحد پیدا نشد",
      errorCode: "PROCESSING_ERROR",
    });
    expect(tx.payment.create).not.toHaveBeenCalled();
  });
});

describe("the bank row's report category", () => {
  const parkingCard = () => {
    tx.shop.findFirst.mockResolvedValue({ ...shop, type: "PARKING" });
    (db.bankTransaction.findUnique as jest.Mock).mockResolvedValue(bankRow({ recieverAccount: YEARLY_CARD }));
  };
  const category = () => (claimBankTransaction as jest.Mock).mock.calls[0][1].category;

  it("is rent for a transfer to a parking unit's yearly card", async () => {
    parkingCard();
    await registerCardTransfer("bank-1");
    expect(category()).toBe("RENT");
  });

  it("is rent for a bounced transfer from a parking unit's yearly card", async () => {
    parkingCard();
    await registerBouncedTransfer("bank-1");
    expect(category()).toBe("RENT");
  });

  it.each([
    ["BOARD", true, "RENT"],
    ["STORAGE", true, "RENT"],
    ["KIOSK", true, "YEARLY"],
    ["STORE", true, "YEARLY"],
    ["KIOSK", false, "MONTHLY"],
  ])("is right for a %s payment entered from a bank row (proprietor %p)", async (type, proprietor, expected) => {
    (db.person.findUnique as jest.Mock).mockResolvedValue({ id: "person-1", firstName: "علی", lastName: "رضایی" });
    (db.shop.findUnique as jest.Mock).mockResolvedValue({ ...shop, type });
    Object.assign(tx, { bankTransaction: { findUnique: jest.fn().mockResolvedValue(bankRow()) } });

    await createPaymentFromBankRow({
      shopId: "shop-1", personId: "person-1", date: new Date("2025-08-05T00:00:00Z"), amount: 2_500_000,
      description: "", type: "BANK_TRANSFER", proprietor, bankTransactionId: "bank-1",
    });

    expect(category()).toBe(expected);
  });
});

describe("registerBouncedTransfer", () => {
  it("charges a bounced transfer back to the person it was credited to", async () => {
    (db.bankTransaction.findUnique as jest.Mock).mockResolvedValue(bankRow());

    const result = await registerBouncedTransfer("bank-1");

    expect(result).toEqual({
      success: true,
      message: "ردیف برگشتی با موفقیت ثبت شد",
      chargeId: "charge-1",
    });
    expect(tx.operation.create).toHaveBeenCalledTimes(1);
    expect(tx.charge.create.mock.calls[0][0].data).toMatchObject({
      amount: 2_500_000,
      personId: "renter-1",
      proprietor: false,
      operationId: "op-1",
      bankTransactionId: "bank-1",
    });
    expect((claimBankTransaction as jest.Mock).mock.calls[0][1]).toMatchObject({
      referenceId: "charge-1",
      category: "MONTHLY",
    });
  });

  it("refuses a row already charged back", async () => {
    (db.bankTransaction.findUnique as jest.Mock).mockResolvedValue(bankRow());
    (db.charge.findFirst as jest.Mock).mockResolvedValue({ id: "charge-0" });

    const result = await registerBouncedTransfer("bank-1");

    expect(result).toEqual({ success: false, message: "تراکنش قبلا ثبت شده است" });
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});

describe("manual payment entry", () => {
  const form = {
    shopId: "shop-1",
    personId: "person-1",
    date: new Date("2025-08-05T00:00:00Z"),
    amount: 2_500_000,
    description: "",
    type: "CASH",
  };

  beforeEach(() => {
    (db.person.findUnique as jest.Mock).mockResolvedValue({
      id: "person-1",
      firstName: "علی",
      lastName: "رضایی",
    });
  });

  it.each(["PARKING", "BOARD", "STORAGE"])(
    "refuses a monthly payment on a %s, which has no monthly list",
    async (type) => {
      (db.shop.findUnique as jest.Mock).mockResolvedValue({ ...shop, type });

      await expect(
        createPayment({ ...form, proprietor: false, receiptImageUrl: "" })
      ).rejects.toThrow(errorMSG.monthlyBucketUnavailable);
      await expect(
        createPaymentFromBankRow({
          ...form,
          proprietor: false,
          bankTransactionId: "bank-1",
        })
      ).rejects.toThrow(errorMSG.monthlyBucketUnavailable);
      expect(db.payment.create).not.toHaveBeenCalled();
      expect(db.$transaction).not.toHaveBeenCalled();
    }
  );

  it("still takes a مالکانه payment on a parking unit", async () => {
    (db.shop.findUnique as jest.Mock).mockResolvedValue({ ...shop, type: "PARKING" });

    await createPayment({ ...form, proprietor: true, receiptImageUrl: "" });

    expect((db.payment.create as jest.Mock).mock.calls[0][0].data).toMatchObject({
      proprietor: true,
      amount: 2_500_000,
    });
  });

  it("still takes a monthly payment on a store", async () => {
    (db.shop.findUnique as jest.Mock).mockResolvedValue(shop);

    await createPayment({ ...form, proprietor: false, receiptImageUrl: "" });

    expect(db.payment.create).toHaveBeenCalledTimes(1);
  });
});

describe("manual payment amount", () => {
  const form = {
    shopId: "shop-1",
    personId: "person-1",
    date: new Date("2025-08-05T00:00:00Z"),
    description: "",
    type: "CASH",
    proprietor: true,
    receiptImageUrl: "",
  };

  it.each([
    ["past the database limit", 2_147_483_648],
    ["a fraction", 1000.5],
    ["zero", 0],
    ["negative", -5],
  ])("refuses an amount %s with a readable message", async (_label, amount) => {
    await expect(createPayment({ ...form, amount })).rejects.toThrow(
      errorMSG.invalidAmount
    );
    await expect(
      createPaymentFromBankRow({ ...form, amount, bankTransactionId: "bank-1" })
    ).rejects.toThrow(errorMSG.invalidAmount);
    expect(db.payment.create).not.toHaveBeenCalled();
  });

  it("takes the largest amount the column holds", async () => {
    (db.person.findUnique as jest.Mock).mockResolvedValue({
      id: "person-1",
      firstName: "علی",
      lastName: "رضایی",
    });
    (db.shop.findUnique as jest.Mock).mockResolvedValue(shop);

    await createPayment({ ...form, amount: 2_147_483_647 });

    expect(db.payment.create).toHaveBeenCalledTimes(1);
  });
});
