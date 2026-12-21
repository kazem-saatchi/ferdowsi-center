import { buildRoll, RollUnit, summarizeRoll, summarizeWeights } from "@/server/elections/roll";

jest.mock("@/lib/db", () => ({ db: {} }));

const unit = (over: Partial<RollUnit>): RollUnit => ({
  ownerId: "o1",
  ownerName: "مالک یک",
  plaque: 1,
  area: 10,
  type: "STORE",
  isActive: true,
  ...over,
});

const UNITS: RollUnit[] = [
  // Afshar: three units, 412 m² in all
  unit({ ownerId: "a", ownerName: "مهرداد افشار", plaque: 105, area: 200 }),
  unit({ ownerId: "a", ownerName: "مهرداد افشار", plaque: 104, area: 112.4, type: "OFFICE" }),
  unit({ ownerId: "a", ownerName: "مهرداد افشار", plaque: 106, area: 99.6 }),
  // Kaviani: one unit
  unit({ ownerId: "k", ownerName: "حسین کاویانی", plaque: 212, area: 42 }),
  // Units that carry no vote
  unit({ ownerId: "k", ownerName: "حسین کاویانی", plaque: 900, area: 12, type: "PARKING" }),
  unit({ ownerId: "p", ownerName: "پارکینگ‌دار", plaque: 901, area: 12, type: "PARKING" }),
  unit({ ownerId: "b", ownerName: "تابلودار", plaque: 902, area: 2, type: "BOARD" }),
  unit({ ownerId: "s", ownerName: "انباردار", plaque: 903, area: 8, type: "STORAGE" }),
  unit({ ownerId: "q", ownerName: "غرفه‌دار", plaque: 904, area: 4, type: "KIOSK" }),
  unit({ ownerId: "x", ownerName: "غیرفعال", plaque: 300, area: 50, isActive: false }),
];

describe("buildRoll", () => {
  it("groups active STORE and OFFICE units by owner, one row each", () => {
    const roll = buildRoll(UNITS, "PER_UNIT");
    expect(roll.map((o) => o.ownerId).sort()).toEqual(["a", "k"]);
    const afshar = roll.find((o) => o.ownerId === "a")!;
    expect(afshar).toMatchObject({ plaques: [104, 105, 106], unitCount: 3, area: 412 });
  });

  it("leaves out owners of only parking, board, storage, kiosk or inactive units", () => {
    const ids = buildRoll(UNITS, "PER_UNIT").map((o) => o.ownerId);
    for (const id of ["p", "b", "s", "q", "x"]) expect(ids).not.toContain(id);
    // Kaviani's parking adds nothing
    expect(buildRoll(UNITS, "PER_UNIT").find((o) => o.ownerId === "k")).toMatchObject({
      plaques: [212],
      unitCount: 1,
      area: 42,
    });
  });

  it("weighs one per unit, or by total area", () => {
    const perUnit = buildRoll(UNITS, "PER_UNIT");
    const byArea = buildRoll(UNITS, "BY_AREA");
    expect(perUnit.find((o) => o.ownerId === "a")!.weight).toBe(3);
    expect(byArea.find((o) => o.ownerId === "a")!.weight).toBe(412);
    expect(byArea.find((o) => o.ownerId === "k")!.weight).toBe(42);
  });
});

describe("summarizeRoll", () => {
  it("gives total weight, quorum and the largest owner's share for both weightings", () => {
    const summary = summarizeRoll(UNITS, 50);
    expect(summary).toMatchObject({ voters: 2, units: 4, area: 454 });
    expect(summary.byWeighting.PER_UNIT).toEqual({
      totalWeight: 4,
      quorumWeight: 2,
      largest: { ownerName: "مهرداد افشار", weight: 3, share: 0.75 },
    });
    expect(summary.byWeighting.BY_AREA.totalWeight).toBe(454);
    expect(summary.byWeighting.BY_AREA.quorumWeight).toBe(227);
    expect(summary.byWeighting.BY_AREA.largest?.share).toBeCloseTo(412 / 454);
  });

  it("uses the quorum percent given", () => {
    expect(summarizeRoll(UNITS, 60).byWeighting.PER_UNIT.quorumWeight).toBe(2.4);
  });

  it("has no largest owner on an empty roll", () => {
    expect(summarizeWeights([], "PER_UNIT", 50)).toEqual({
      totalWeight: 0,
      quorumWeight: 0,
      largest: null,
    });
  });
});
