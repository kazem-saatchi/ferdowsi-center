import { db } from "@/lib/db";
import {
  CLOSE_TRANSACTION,
  closeElection,
  secureShuffle,
  Shuffle,
} from "@/server/elections/elections";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));

const mockDb = db as unknown as DbMock;
const actor = { id: "admin-1", firstName: "سمیرا", lastName: "احمدی" };
const closesAt = new Date("2027-01-12T16:30:00Z");
const after = new Date(closesAt.getTime() + 4 * 60_000);

const election = { id: "e1", status: "OPEN", closesAt };

// As the database returns them: by receipt code.
const BALLOTS = [
  { id: "b-3", receiptCode: "2AAAAAAA", blank: false, annulled: false, choices: [{ candidateId: "c1" }, { candidateId: "c2" }] },
  { id: "b-1", receiptCode: "3BBBBBBB", blank: true, annulled: false, choices: [] },
  { id: "b-2", receiptCode: "4CCCCCCC", blank: false, annulled: true, choices: [{ candidateId: "c5" }] },
  { id: "b-4", receiptCode: "5DDDDDDD", blank: false, annulled: false, choices: [{ candidateId: "c2" }] },
];

/** Deterministic stand-in for the random shuffle: reverses. */
const reverse: Shuffle = (items) => [...items].reverse();

function setUp(over: { election?: object; updated?: number; ballots?: typeof BALLOTS } = {}) {
  const ballots = over.ballots ?? BALLOTS;
  mockDb.election.findUnique.mockResolvedValue({ ...election, ...over.election });
  mockDb.election.updateMany.mockResolvedValue({ count: over.updated ?? 1 });
  mockDb.ballot.findMany.mockResolvedValue(ballots);
  mockDb.ballotChoice.deleteMany.mockResolvedValue({
    count: ballots.reduce((n, b) => n + b.choices.length, 0),
  });
  mockDb.ballot.deleteMany.mockResolvedValue({ count: ballots.length });
  mockDb.ballot.createMany.mockImplementation(async ({ data }) => ({ count: data.length }));
  mockDb.ballotChoice.createMany.mockImplementation(async ({ data }) => ({ count: data.length }));
  mockDb.electionAccessLog.create.mockResolvedValue({});
}

const written = (model: "ballot" | "ballotChoice") =>
  mockDb[model].createMany.mock.calls.flatMap((call) => call[0].data);

beforeEach(() => jest.clearAllMocks());

describe("closeElection", () => {
  it("is refused before closesAt, without touching anything", async () => {
    setUp();
    await expect(
      closeElection({ id: "e1" }, actor, new Date(closesAt.getTime() - 60_000), reverse)
    ).rejects.toThrow(errorMSG.electionCloseTooEarly);
    expect(mockDb.$transaction).not.toHaveBeenCalled();
  });

  it("is refused unless the election is OPEN", async () => {
    for (const status of ["DRAFT", "CLOSED", "PUBLISHED", "CANCELLED"]) {
      setUp({ election: { status } });
      await expect(closeElection({ id: "e1" }, actor, after, reverse)).rejects.toThrow(
        errorMSG.electionNotOpen
      );
    }
    expect(mockDb.election.updateMany).not.toHaveBeenCalled();
  });

  it("is refused when the conditional update changes no row (closed or extended meanwhile)", async () => {
    setUp({ updated: 0 });
    await expect(closeElection({ id: "e1" }, actor, after, reverse)).rejects.toThrow(
      errorMSG.electionCloseChanged
    );
    expect(mockDb.ballot.deleteMany).not.toHaveBeenCalled();
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it("flips OPEN to CLOSED only when closesAt has passed, in the same statement", async () => {
    setUp();
    await closeElection({ id: "e1" }, actor, after, reverse);
    expect(mockDb.election.updateMany).toHaveBeenCalledWith({
      where: { id: "e1", status: "OPEN", closesAt: { lte: after } },
      data: { status: "CLOSED", closedAt: after, closedBy: "admin-1" },
    });
    expect(mockDb.$transaction).toHaveBeenCalledWith(expect.any(Function), CLOSE_TRANSACTION);
  });

  it("writes back every ballot and choice, keeping ids, codes and flags, in the shuffled order", async () => {
    setUp();
    const result = await closeElection({ id: "e1" }, actor, after, reverse);
    expect(result.ballots).toBe(4);

    // Read in receipt-code order, never by id or insertion.
    expect(mockDb.ballot.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { electionId: "e1" },
        orderBy: { receiptCode: "asc" },
      })
    );
    // Choices go before their ballots (foreign key), then the ballots.
    const choiceDelete = mockDb.ballotChoice.deleteMany.mock.invocationCallOrder[0];
    const ballotDelete = mockDb.ballot.deleteMany.mock.invocationCallOrder[0];
    expect(choiceDelete).toBeLessThan(ballotDelete);
    expect(mockDb.ballotChoice.deleteMany).toHaveBeenCalledWith({
      where: { ballot: { electionId: "e1" } },
    });
    expect(mockDb.ballot.deleteMany).toHaveBeenCalledWith({ where: { electionId: "e1" } });

    const ballots = written("ballot");
    expect(ballots.map((b) => b.id)).toEqual(["b-4", "b-2", "b-1", "b-3"]);
    // Same set of rows, field for field.
    const strip = ({ choices: _c, ...rest }: (typeof BALLOTS)[number]) => ({ ...rest, electionId: "e1" });
    expect([...ballots].sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      BALLOTS.map(strip).sort((a, b) => a.id.localeCompare(b.id))
    );

    const choices = written("ballotChoice");
    expect(choices).toEqual([
      { ballotId: "b-4", candidateId: "c2" },
      { ballotId: "b-2", candidateId: "c5" },
      { ballotId: "b-3", candidateId: "c2" },
      { ballotId: "b-3", candidateId: "c1" },
    ]);
    // Ballots are inserted before their choices.
    expect(mockDb.ballot.createMany.mock.invocationCallOrder[0]).toBeLessThan(
      mockDb.ballotChoice.createMany.mock.invocationCallOrder[0]
    );
  });

  it("changes the stored order with the real shuffle, and keeps every row", async () => {
    const many = Array.from({ length: 300 }, (_, i) => ({
      id: `b-${i}`,
      receiptCode: `C${String(i).padStart(7, "0")}`,
      blank: i % 7 === 0,
      annulled: i % 50 === 0,
      choices: i % 7 === 0 ? [] : [{ candidateId: `c${i % 5}` }],
    }));
    setUp({ ballots: many });
    await closeElection({ id: "e1" }, actor, after);
    const ids = written("ballot").map((b) => b.id);
    expect(ids).toHaveLength(300);
    expect(new Set(ids)).toEqual(new Set(many.map((b) => b.id)));
    expect(ids).not.toEqual(many.map((b) => b.id));
    // Written in batches.
    expect(mockDb.ballot.createMany.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(written("ballotChoice")).toHaveLength(many.filter((b) => b.choices.length).length);
  });

  it("rolls back when fewer rows go back than came out", async () => {
    setUp();
    mockDb.ballot.createMany.mockResolvedValue({ count: 3 });
    await expect(closeElection({ id: "e1" }, actor, after, reverse)).rejects.toThrow(
      errorMSG.ballotShuffleMismatch
    );
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it("logs ELECTION_CLOSED with the count only: no ballot id or receipt code", async () => {
    setUp();
    await closeElection({ id: "e1" }, actor, after, reverse);
    expect(mockDb.electionAccessLog.create).toHaveBeenCalledTimes(1);
    const row = mockDb.electionAccessLog.create.mock.calls[0][0].data;
    expect(row).toMatchObject({
      electionId: "e1",
      event: "ELECTION_CLOSED",
      actorId: "admin-1",
      meta: { actorName: "سمیرا احمدی", ballots: 4 },
    });
    const text = JSON.stringify(row);
    for (const ballot of BALLOTS) {
      expect(text).not.toContain(ballot.id);
      expect(text).not.toContain(ballot.receiptCode);
    }
  });

  it("closes an election with no ballots", async () => {
    setUp({ ballots: [] });
    await expect(closeElection({ id: "e1" }, actor, after, reverse)).resolves.toMatchObject({
      ballots: 0,
    });
  });
});

describe("secureShuffle", () => {
  it("returns a permutation and leaves the input alone", () => {
    const input = Array.from({ length: 50 }, (_, i) => i);
    const out = secureShuffle(input);
    expect(input).toEqual(Array.from({ length: 50 }, (_, i) => i));
    expect([...out].sort((a, b) => a - b)).toEqual(input);
  });

  it("puts each item first about equally often", () => {
    const firsts = [0, 0, 0, 0];
    for (let i = 0; i < 4000; i++) firsts[secureShuffle([0, 1, 2, 3])[0]]++;
    for (const count of firsts) {
      expect(count).toBeGreaterThan(800);
      expect(count).toBeLessThan(1200);
    }
  });
});
