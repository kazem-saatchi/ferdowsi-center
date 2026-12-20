import {
  findAllHistories,
  findHistoriesByPerson,
  findHistoriesByShop,
} from "@/server/history/queries";
import { db } from "@/lib/db";

jest.mock("@/lib/db", () => ({
  db: { shopHistory: { findMany: jest.fn().mockResolvedValue([]) } },
}));

const BY_PERIOD = [{ startDate: "desc" }, { createdAt: "desc" }];

describe("history lists", () => {
  it.each([
    ["all", () => findAllHistories(), undefined],
    ["by person", () => findHistoriesByPerson("p1"), { personId: "p1" }],
    ["by shop", () => findHistoriesByShop("s1"), { shopId: "s1" }],
  ])("lists %s newest period first, not by creation", async (_label, find, where) => {
    (db.shopHistory.findMany as jest.Mock).mockClear();

    await find();

    expect(db.shopHistory.findMany).toHaveBeenCalledWith(
      where ? { where, orderBy: BY_PERIOD } : { orderBy: BY_PERIOD }
    );
  });
});
