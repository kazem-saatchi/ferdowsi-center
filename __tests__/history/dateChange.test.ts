import {
  applyHistoryDateChange,
  previewHistoryDateChange,
  updateHistoryDate,
} from "@/server/history/dateChange";
import { db } from "@/lib/db";
import { recomputeShopCharges } from "@/server/charges/recalc";
import { errorMSG } from "@/utils/messages";

jest.mock("@/lib/db", () => ({ db: { $transaction: jest.fn() } }));
jest.mock("@/server/charges/recalc", () => ({
  recomputeShopCharges: jest.fn(),
}));

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

const tx = {
  shopHistory: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
  },
};

/** The renter's period 1404-05-01 .. 1404-08-01, with the owner's period
 *  before it ending on the same boundary. */
const renterRow = {
  id: "h2",
  shopId: "s1",
  personId: "r1",
  type: "ActiveByRenter",
  startDate: d("2025-07-23"),
  endDate: d("2025-10-23"),
};
const ownerRow = {
  id: "h1",
  shopId: "s1",
  personId: "o1",
  type: "ActiveByOwner",
  startDate: d("2025-01-01"),
  endDate: d("2025-07-23"),
};

const edit = (over: Record<string, unknown> = {}) => ({
  id: "h2",
  shopId: "s1",
  personId: "r1",
  date: d("2025-08-01"),
  type: "startDate" as const,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  tx.shopHistory.findUnique.mockResolvedValue(renterRow);
  tx.shopHistory.findFirst.mockResolvedValue(ownerRow);
  (db.$transaction as jest.Mock).mockImplementation(
    async (fn: (client: typeof tx) => unknown) => fn(tx)
  );
  (recomputeShopCharges as jest.Mock).mockResolvedValue({
    diffs: [],
    unbilledRent: [],
  });
});

describe("applyHistoryDateChange", () => {
  it("moves a start and the end of the occupancy row before it", async () => {
    const result = await applyHistoryDateChange(tx as never, edit());

    expect(tx.shopHistory.findFirst).toHaveBeenCalledWith({
      where: {
        shopId: "s1",
        id: { not: "h2" },
        type: { in: ["ActiveByOwner", "ActiveByRenter", "InActive"] },
        endDate: renterRow.startDate,
      },
    });
    expect(tx.shopHistory.update).toHaveBeenCalledWith({
      where: { id: "h1" },
      data: { endDate: d("2025-08-01"), startDate: ownerRow.startDate },
    });
    expect(tx.shopHistory.update).toHaveBeenCalledWith({
      where: { id: "h2" },
      data: { startDate: d("2025-08-01"), endDate: renterRow.endDate },
    });
    expect(result).toEqual({
      shopId: "s1",
      occupancyChange: { from: renterRow.startDate, to: d("2025-08-01") },
    });
  });

  it("pairs an ownership row only with ownership, and moves no occupancy", async () => {
    tx.shopHistory.findUnique.mockResolvedValue({ ...renterRow, type: "Ownership" });
    tx.shopHistory.findFirst.mockResolvedValue(null);

    const result = await applyHistoryDateChange(tx as never, edit());

    expect(tx.shopHistory.findFirst.mock.calls[0][0].where.type).toEqual({
      equals: "Ownership",
    });
    expect(tx.shopHistory.update).toHaveBeenCalledTimes(1);
    expect(result.occupancyChange).toBeNull();
  });

  it.each([
    ["a start after the row's end", edit({ date: d("2025-11-01") }), errorMSG.invalidStartDate],
    ["a start before the previous row's start", edit({ date: d("2024-12-01") }), errorMSG.invalidStartDate],
    ["an end before the row's start", edit({ type: "endDate", date: d("2025-07-01") }), errorMSG.invalidEndDate],
    ["another shop's row", edit({ shopId: "s9" }), errorMSG.shopIdMismatch],
  ])("refuses %s and writes nothing", async (_label, data, message) => {
    await expect(applyHistoryDateChange(tx as never, data)).rejects.toThrow(message);
    expect(tx.shopHistory.update).not.toHaveBeenCalled();
  });

  it.each([
    ["a start on the row's own end", edit({ date: d("2025-10-23") }), errorMSG.invalidStartDate],
    ["a start on the previous row's start", edit({ date: d("2025-01-01") }), errorMSG.invalidStartDate],
    ["an end on the row's own start", edit({ type: "endDate", date: d("2025-07-23") }), errorMSG.invalidEndDate],
    // 20:30 UTC on 22 Oct is already 23 Oct in Tehran: the same day as the end.
    ["a start later the same Tehran day as the end", edit({ date: new Date("2025-10-22T21:00:00Z") }), errorMSG.invalidStartDate],
  ])("refuses %s, which would leave a period no days", async (_label, data, message) => {
    await expect(applyHistoryDateChange(tx as never, data)).rejects.toThrow(message);
    expect(tx.shopHistory.update).not.toHaveBeenCalled();
  });

  it("refuses an end on the next row's end", async () => {
    tx.shopHistory.findUnique.mockResolvedValue(ownerRow);
    tx.shopHistory.findFirst.mockResolvedValue(renterRow);

    await expect(
      applyHistoryDateChange(
        tx as never,
        edit({ id: "h1", personId: "o1", type: "endDate", date: d("2025-10-23") })
      )
    ).rejects.toThrow(errorMSG.invalidEndDate);
    expect(tx.shopHistory.update).not.toHaveBeenCalled();
  });

  it("still takes a date one day inside the period", async () => {
    await applyHistoryDateChange(tx as never, edit({ date: d("2025-10-22") }));

    expect(tx.shopHistory.update).toHaveBeenCalledTimes(2);
  });

  it("refuses to set an end on a still-open row", async () => {
    tx.shopHistory.findUnique.mockResolvedValue({ ...renterRow, endDate: null });

    await expect(
      applyHistoryDateChange(tx as never, edit({ type: "endDate" }))
    ).rejects.toThrow(errorMSG.invalidEndDate);
  });
});

describe("previewHistoryDateChange / updateHistoryDate", () => {
  it("previews with apply: false and rolls the change back", async () => {
    (recomputeShopCharges as jest.Mock).mockResolvedValue({
      diffs: [{ operationId: "op-1" }],
      unbilledRent: [],
    });
    // The real $transaction rolls back when the callback throws; the preview
    // must still return the diff it computed.
    const result = await previewHistoryDateChange(edit());

    expect((recomputeShopCharges as jest.Mock).mock.calls[0][2]).toEqual({
      apply: false,
      changedDays: { from: renterRow.startDate, to: d("2025-08-01") },
    });
    expect(result.diffs).toEqual([{ operationId: "op-1" }]);
  });

  it("commits with apply: true and warns when charges were kept", async () => {
    (recomputeShopCharges as jest.Mock).mockResolvedValue({
      diffs: [{ operationId: "op-1", noOccupantInWindow: true }],
      unbilledRent: [],
    });

    const result = await updateHistoryDate(edit());

    expect((recomputeShopCharges as jest.Mock).mock.calls[0][2].apply).toBe(true);
    expect(result.noOccupantWindows).toBe(true);
  });
});
