import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { OPEN_TRANSACTION, openElection } from "@/server/elections/elections";
import { decryptToken, hashToken } from "@/server/elections/tokens";
import { getVoterRoll } from "@/server/elections/queries";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));

const mockDb = db as unknown as DbMock;
const actor = { id: "admin-1", firstName: "سمیرا", lastName: "احمدی" };
const now = new Date("2027-01-04T06:42:00Z");

const draft = {
  id: "e1",
  title: "انتخابات هیئت مدیره",
  status: "DRAFT",
  weighting: "PER_UNIT",
  opensAt: new Date("2027-01-05T04:30:00Z"),
  closesAt: new Date("2027-01-12T16:30:00Z"),
  quorumPercent: 50,
};

const shop = (ownerId: string, ownerName: string, plaque: number, area: number, over = {}) => ({
  ownerId,
  ownerName,
  plaque,
  area,
  type: "STORE",
  isActive: true,
  owner: { phoneOne: `0912000${ownerId.padStart(4, "0")}` },
  ...over,
});

const SHOPS = [
  shop("a", "مهرداد افشار", 105, 200),
  shop("a", "مهرداد افشار", 104, 112.4, { type: "OFFICE" }),
  shop("k", "حسین کاویانی", 212, 42, { owner: { phoneOne: " 0935 220 7714 " } }),
  // The query asks for STORE and OFFICE only; should anything else come
  // back, the roll still ignores it.
  shop("p", "پارکینگ‌دار", 901, 12, { type: "PARKING" }),
];

function setUp(over: { election?: object; races?: object[]; inspectors?: object[] } = {}) {
  mockDb.election.findUnique.mockResolvedValue({ ...draft, ...over.election });
  mockDb.election.updateMany.mockResolvedValue({ count: 1 });
  mockDb.electionRace.findMany.mockResolvedValue(
    over.races ?? [
      { id: "r1", title: "هیئت مدیره", seats: 1, candidates: [{ id: "c1", withdrawn: false }] },
      {
        id: "r2",
        title: "بازرس",
        seats: 1,
        candidates: [
          { id: "c2", withdrawn: false },
          { id: "c3", withdrawn: false },
        ],
      },
    ]
  );
  mockDb.electionInspector.findMany.mockResolvedValue(
    over.inspectors ?? [
      { personName: "مهناز کریمی", publicKey: "{}" },
      { personName: "داوود فرهمند", publicKey: "{}" },
    ]
  );
  mockDb.shop.findMany.mockResolvedValue(SHOPS);
  mockDb.electionVoter.createMany.mockResolvedValue({ count: 0 });
  mockDb.electionTally.createMany.mockResolvedValue({ count: 0 });
  mockDb.electionAccessLog.create.mockResolvedValue({});
}

const createdRows = () =>
  mockDb.electionVoter.createMany.mock.calls.flatMap((call) => call[0].data);

beforeEach(() => {
  jest.clearAllMocks();
  process.env.ELECTION_TOKEN_KEY = randomBytes(32).toString("base64");
});

afterAll(() => {
  delete process.env.ELECTION_TOKEN_KEY;
});

describe("opening an election", () => {
  it("flips the status only from DRAFT, with a conditional update, in a long enough transaction", async () => {
    setUp();
    await openElection({ id: "e1" }, actor, now);
    expect(mockDb.election.updateMany).toHaveBeenCalledWith({
      where: { id: "e1", status: "DRAFT" },
      data: { status: "OPEN", openedAt: now, openedBy: "admin-1" },
    });
    expect(mockDb.$transaction).toHaveBeenCalledWith(expect.any(Function), OPEN_TRANSACTION);
    expect(OPEN_TRANSACTION.timeout).toBeGreaterThan(5000);
  });

  it("creates every tally row at zero: one per candidate and one BLANK per race", async () => {
    setUp();
    await openElection({ id: "e1" }, actor, now);
    expect(mockDb.electionTally.createMany).toHaveBeenCalledTimes(1);
    expect(mockDb.electionTally.createMany.mock.calls[0][0].data).toEqual([
      { raceId: "r1", key: "c1", weight: 0, ballots: 0 },
      { raceId: "r1", key: "BLANK", weight: 0, ballots: 0 },
      { raceId: "r2", key: "c2", weight: 0, ballots: 0 },
      { raceId: "r2", key: "c3", weight: 0, ballots: 0 },
      { raceId: "r2", key: "BLANK", weight: 0, ballots: 0 },
    ]);
    expect(mockDb.electionTally.upsert).not.toHaveBeenCalled();
  });

  it("gives a race without candidates its BLANK row", async () => {
    setUp({ races: [{ id: "r1", title: "هیئت مدیره", seats: 5, candidates: [] }] });
    await openElection({ id: "e1" }, actor, now);
    expect(mockDb.electionTally.createMany.mock.calls[0][0].data).toEqual([
      { raceId: "r1", key: "BLANK", weight: 0, ballots: 0 },
    ]);
  });

  it("refuses when the conditional update changes nothing (opened meanwhile)", async () => {
    setUp();
    mockDb.election.updateMany.mockResolvedValue({ count: 0 });
    await expect(openElection({ id: "e1" }, actor, now)).rejects.toThrow(errorMSG.electionNotDraft);
    expect(mockDb.electionVoter.createMany).not.toHaveBeenCalled();
    expect(mockDb.electionTally.createMany).not.toHaveBeenCalled();
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it("refuses an election that is no longer a draft before starting", async () => {
    setUp({ election: { status: "OPEN" } });
    await expect(openElection({ id: "e1" }, actor, now)).rejects.toThrow(errorMSG.electionNotDraft);
    expect(mockDb.election.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    ["no races", { races: [] }, errorMSG.electionNoRaces],
    ["a close time in the past", { election: { closesAt: new Date("2027-01-04T06:00:00Z") } }, errorMSG.electionClosesInPast],
    ["no inspectors", { inspectors: [] }, errorMSG.electionHasNoInspectors],
    [
      "an inspector without a key",
      { inspectors: [{ personName: "مهناز کریمی", publicKey: "{}" }, { personName: "داوود فرهمند", publicKey: null }] },
      errorMSG.inspectorKeyMissing,
    ],
  ])("refuses with %s, and makes no voters", async (_what, over, message) => {
    setUp(over);
    await expect(openElection({ id: "e1" }, actor, now)).rejects.toThrow(message);
    expect(mockDb.electionVoter.createMany).not.toHaveBeenCalled();
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it("names the inspector without a key", async () => {
    setUp({ inspectors: [{ personName: "داوود فرهمند", publicKey: null }] });
    await expect(openElection({ id: "e1" }, actor, now)).rejects.toThrow("داوود فرهمند");
  });

  it("only warns about a race with fewer candidates than seats", async () => {
    setUp({ races: [{ id: "r1", title: "هیئت مدیره", seats: 5, candidates: [] }] });
    const result = await openElection({ id: "e1" }, actor, now);
    expect(result.warnings).toHaveLength(1);
    expect(result.voters).toBe(2);
  });

  it("reads only active STORE and OFFICE units, inside the transaction", async () => {
    setUp();
    await openElection({ id: "e1" }, actor, now);
    expect(mockDb.shop.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isActive: true, type: { in: ["STORE", "OFFICE"] } } })
    );
    expect(createdRows().map((row) => row.personId).sort()).toEqual(["a", "k"]);
  });

  it("creates one voter per owner with a snapshot weighted per unit", async () => {
    setUp();
    await openElection({ id: "e1" }, actor, now);
    const rows = createdRows();
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.personId === "a")).toMatchObject({
      electionId: "e1",
      personName: "مهرداد افشار",
      plaques: [104, 105],
      unitCount: 2,
      area: 312.4,
      weight: 2,
      phone: "0912000000a",
    });
    expect(rows.find((row) => row.personId === "k")).toMatchObject({
      weight: 1,
      phone: "0935 220 7714",
    });
  });

  it("weighs by area when the election says so", async () => {
    setUp({ election: { weighting: "BY_AREA" } });
    await openElection({ id: "e1" }, actor, now);
    const rows = createdRows();
    expect(rows.find((row) => row.personId === "a")!.weight).toBe(312.4);
    expect(rows.find((row) => row.personId === "k")!.weight).toBe(42);
  });

  it("stores each token only hashed and encrypted, never in plain", async () => {
    setUp();
    await openElection({ id: "e1" }, actor, now);
    const rows = createdRows();
    const tokens = rows.map((row) => decryptToken(row.tokenCipher));
    expect(new Set(tokens).size).toBe(rows.length);
    rows.forEach((row, i) => {
      expect(tokens[i]).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(row.tokenHash).toBe(hashToken(tokens[i]));
      expect(JSON.stringify(row)).not.toContain(tokens[i]);
    });
  });

  it("logs ELECTION_OPENED with the totals and the inspectors", async () => {
    setUp();
    await openElection({ id: "e1" }, actor, now);
    expect(mockDb.electionAccessLog.create).toHaveBeenCalledTimes(1);
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data).toMatchObject({
      electionId: "e1",
      event: "ELECTION_OPENED",
      actorId: "admin-1",
      meta: {
        actorName: "سمیرا احمدی",
        voters: 2,
        units: 3,
        weighting: "PER_UNIT",
        totalWeight: 3,
        quorumWeight: 1.5,
        inspectors: ["مهناز کریمی", "داوود فرهمند"],
      },
    });
  });

  it("writes voters in batches", async () => {
    setUp();
    const many = Array.from({ length: 1201 }, (_, i) => shop(`o${i}`, `مالک ${i}`, i + 1, 10));
    mockDb.shop.findMany.mockResolvedValue(many);
    await openElection({ id: "e1" }, actor, now);
    expect(mockDb.electionVoter.createMany).toHaveBeenCalledTimes(3);
    expect(createdRows()).toHaveLength(1201);
  });
});

describe("the Voters tab", () => {
  it("previews the live roll while DRAFT, with phones checked and the open checks", async () => {
    setUp({ inspectors: [] });
    mockDb.electionInspector.findMany.mockResolvedValue([
      { personName: "مهناز کریمی", keySetAt: null },
    ]);
    mockDb.shop.findMany.mockResolvedValue([
      ...SHOPS,
      shop("n", "نادر فتحی", 147, 29, { owner: { phoneOne: "" } }),
    ]);
    const roll = await getVoterRoll("e1", now);
    expect(roll.frozen).toBe(false);
    expect(roll.totals).toMatchObject({
      voters: 3,
      units: 4,
      unitsByType: { STORE: 3, OFFICE: 1 },
      totalWeight: 4,
      quorumWeight: 2,
      badPhones: 2, // "0912000000a" and the empty one
    });
    expect(roll.rows.find((r) => r.personName === "حسین کاویانی")!.phoneOk).toBe(true);
    expect(roll.checks!.blocking).toEqual([expect.stringContaining(errorMSG.inspectorKeyMissing)]);
  });

  it("shows the frozen roll once open, not the live one", async () => {
    mockDb.election.findUnique.mockResolvedValue({ ...draft, status: "OPEN", openedAt: now });
    mockDb.electionVoter.findMany.mockResolvedValue([
      {
        id: "v1",
        personName: "حسین کاویانی",
        plaques: [212],
        unitCount: 1,
        area: 42,
        weight: 1,
        phone: "09352207714",
        channel: "ONLINE",
        votedAt: now,
        annulledAt: null,
      },
    ]);
    mockDb.electionAccessLog.findFirst.mockResolvedValue({
      meta: { actorName: "سمیرا احمدی", inspectors: ["مهناز کریمی"] },
    });
    const roll = await getVoterRoll("e1", now);
    expect(mockDb.shop.findMany).not.toHaveBeenCalled();
    expect(roll).toMatchObject({
      frozen: true,
      checks: null,
      opened: { at: now, by: "سمیرا احمدی", inspectors: ["مهناز کریمی"] },
      totals: { voters: 1, totalWeight: 1, quorumWeight: 0.5 },
    });
    expect(roll.rows[0]).toMatchObject({ voted: true, channel: "ONLINE", canVote: false });
    const select = mockDb.electionVoter.findMany.mock.calls[0][0].select;
    expect(select).not.toHaveProperty("tokenCipher");
  });
});
