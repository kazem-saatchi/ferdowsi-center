import { getPersonNameMap, withCurrentPersonNames } from "@/server/persons/names";
import { db } from "@/lib/db";

jest.mock("@/lib/db", () => ({ db: { person: { findMany: jest.fn() } } }));

describe("person names", () => {
  it("looks up each person once and maps id to the current full name", async () => {
    (db.person.findMany as jest.Mock).mockResolvedValue([{ id: "a", firstName: "علی", lastName: "رضایی" }]);

    const names = await getPersonNameMap(["a", "a", "b"]);

    expect(db.person.findMany).toHaveBeenCalledWith({
      where: { id: { in: ["a", "b"] } },
      select: { id: true, firstName: true, lastName: true },
    });
    expect(Array.from(names)).toEqual([["a", "علی رضایی"]]);
  });

  it("asks nothing for no ids", async () => {
    (db.person.findMany as jest.Mock).mockClear();
    expect((await getPersonNameMap([])).size).toBe(0);
    expect(db.person.findMany).not.toHaveBeenCalled();
  });

  it("keeps the stored name when the person is gone", () => {
    const rows = [{ personId: "a", personName: "old" }, { personId: "x", personName: "kept" }];
    expect(withCurrentPersonNames(rows, new Map([["a", "new"]]))).toEqual([
      { personId: "a", personName: "new" },
      { personId: "x", personName: "kept" },
    ]);
  });
});
