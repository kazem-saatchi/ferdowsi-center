import { db } from "@/lib/db";
import {
  computeResults,
  CountInput,
  countsAsVoted,
  getElectionResults,
  rankRace,
  roundWeight,
  CandidateResult,
} from "@/server/elections/results";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));

const mockDb = db as unknown as DbMock;
const at = new Date("2027-01-10T08:00:00Z");

const cand = (id: string, personName: string, withdrawn = false) => ({
  id,
  personName,
  ownerName: personName,
  isRepresentative: false,
  plaques: [100],
  withdrawn,
});

const result = (candidateId: string, weight: number): CandidateResult => ({
  candidateId,
  personName: candidateId,
  ownerName: candidateId,
  isRepresentative: false,
  plaques: [],
  weight,
  ballots: 0,
  rank: 0,
  share: 0,
  outcome: "OTHER",
  ties: [],
});

const voter = (weight: number, over: object = {}) => ({
  weight,
  votedAt: at,
  channel: "ONLINE" as const,
  annulledAt: null,
  revoteAllowed: false,
  ...over,
});

/** Board: 2 seats + 1 alternate; inspector race: 1 seat. 4 counted ballots:
 *  b1 board c1+c2, insp c5
 *  b2 board c1,    insp blank
 *  b3 board c3,    insp c5
 *  b4 board blank, insp blank (all blank) */
function input(over: Partial<CountInput> = {}): CountInput {
  return {
    quorumPercent: 50,
    races: [
      {
        id: "r1",
        title: "هیئت مدیره",
        seats: 2,
        alternates: 1,
        candidates: [
          cand("c1", "مهدی رستگار"),
          cand("c2", "حسین کاویانی"),
          cand("c3", "گلاره سعیدی"),
          cand("c4", "آرین سلطانی"),
          cand("c9", "انصرافی", true),
        ],
      },
      { id: "r2", title: "بازرس", seats: 1, alternates: 0, candidates: [cand("c5", "مینا کاویانی")] },
    ],
    tallies: [
      { raceId: "r1", key: "c1", weight: 5, ballots: 2 },
      { raceId: "r1", key: "c2", weight: 3, ballots: 1 },
      { raceId: "r1", key: "c3", weight: 1, ballots: 1 },
      { raceId: "r1", key: "c4", weight: 0, ballots: 0 },
      { raceId: "r1", key: "c9", weight: 0, ballots: 0 },
      { raceId: "r1", key: "BLANK", weight: 2, ballots: 1 },
      { raceId: "r2", key: "c5", weight: 4, ballots: 2 },
      { raceId: "r2", key: "BLANK", weight: 4, ballots: 2 },
    ],
    voters: [
      voter(3),
      voter(2, { channel: "IN_PERSON" }),
      voter(1, { channel: "PROXY" }),
      voter(2),
      voter(4, { votedAt: null, channel: null }),
      // Annulled without a revote: off the count.
      voter(7, { annulledAt: at }),
    ],
    ballots: { counted: 4, annulled: 1, allBlank: 1 },
    choices: [
      { ballotId: "b1", candidateId: "c1" },
      { ballotId: "b1", candidateId: "c2" },
      { ballotId: "b1", candidateId: "c5" },
      { ballotId: "b2", candidateId: "c1" },
      { ballotId: "b3", candidateId: "c3" },
      { ballotId: "b3", candidateId: "c5" },
    ],
    ...over,
  };
}

beforeEach(() => jest.clearAllMocks());

describe("rankRace", () => {
  it("ranks by weight: elected, then alternates, then the others", () => {
    const { ranked, ties } = rankRace(
      [result("a", 1), result("b", 9), result("c", 5), result("d", 3), result("e", 7)],
      2,
      2
    );
    expect(ranked.map((c) => [c.candidateId, c.rank, c.outcome])).toEqual([
      ["b", 1, "ELECTED"],
      ["e", 2, "ELECTED"],
      ["c", 3, "ALTERNATE"],
      ["d", 4, "ALTERNATE"],
      ["a", 5, "OTHER"],
    ]);
    expect(ties).toEqual([]);
  });

  it("flags a tie at the last seat and leaves it unresolved", () => {
    const { ranked, ties } = rankRace(
      [result("a", 9), result("b", 5), result("c", 5), result("d", 2)],
      2,
      1
    );
    expect(ties).toEqual([
      { boundary: "SEAT", weight: 5, candidateIds: ["b", "c"], names: ["b", "c"], places: 1 },
    ]);
    expect(ranked.map((c) => [c.candidateId, c.rank, c.outcome])).toEqual([
      ["a", 1, "ELECTED"],
      ["b", 2, "TIE"],
      ["c", 2, "TIE"],
      ["d", 4, "OTHER"],
    ]);
  });

  it("flags a tie at the last alternate place", () => {
    const { ranked, ties } = rankRace(
      [result("a", 9), result("b", 8), result("c", 4), result("d", 4), result("e", 4)],
      2,
      2
    );
    expect(ties).toEqual([
      {
        boundary: "ALTERNATE",
        weight: 4,
        candidateIds: ["c", "d", "e"],
        names: ["c", "d", "e"],
        places: 2,
      },
    ]);
    expect(ranked.map((c) => c.outcome)).toEqual(["ELECTED", "ELECTED", "TIE", "TIE", "TIE"]);
  });

  it("flags both boundaries when one group of equal weights spans them", () => {
    const { ties } = rankRace([result("a", 9), result("b", 3), result("c", 3), result("d", 3)], 2, 1);
    expect(ties.map((t) => [t.boundary, t.places])).toEqual([
      ["SEAT", 1],
      ["ALTERNATE", 2],
    ]);
  });

  it("is no tie when the equal weights sit on one side of every boundary", () => {
    const { ranked, ties } = rankRace(
      [result("a", 5), result("b", 5), result("c", 1), result("d", 1)],
      2,
      0
    );
    expect(ties).toEqual([]);
    expect(ranked.map((c) => c.outcome)).toEqual(["ELECTED", "ELECTED", "OTHER", "OTHER"]);
    expect(ranked.map((c) => c.rank)).toEqual([1, 1, 3, 3]);
  });

  it("is no tie with fewer candidates than seats", () => {
    const { ties, ranked } = rankRace([result("a", 0), result("b", 0)], 3, 1);
    expect(ties).toEqual([]);
    expect(ranked.map((c) => c.outcome)).toEqual(["ELECTED", "ELECTED"]);
  });

  it("sees area weights summed in a different order as equal", () => {
    const x = roundWeight(12.1 + 37.4 + 0.2);
    const y = roundWeight(0.2 + 37.4 + 12.1);
    const { ties } = rankRace([result("a", x), result("b", y)], 1, 0);
    expect(ties).toHaveLength(1);
  });
});

describe("computeResults", () => {
  it("counts each race from the tally, without the withdrawn candidate", () => {
    const { races } = computeResults(input());
    const board = races[0];
    expect(board.ranked.map((c) => [c.candidateId, c.weight, c.ballots, c.outcome])).toEqual([
      ["c1", 5, 2, "ELECTED"],
      ["c2", 3, 1, "ELECTED"],
      ["c3", 1, 1, "ALTERNATE"],
      ["c4", 0, 0, "OTHER"],
    ]);
    expect(board.withdrawn.map((c) => c.candidateId)).toEqual(["c9"]);
    expect(board.blank).toEqual({ weight: 2, ballots: 1 });
    expect(board.ballotsWithChoice).toBe(3);
    expect(races[1].ranked.map((c) => [c.candidateId, c.outcome])).toEqual([["c5", "ELECTED"]]);
    expect(races[1].blank).toEqual({ weight: 4, ballots: 2 });
  });

  it("measures turnout against quorum, split by channel, without annulled votes", () => {
    const { turnout, ballots } = computeResults(input());
    expect(turnout).toEqual({
      voters: 6,
      votedVoters: 4,
      totalWeight: 19,
      votedWeight: 8,
      quorumPercent: 50,
      quorumWeight: 9.5,
      quorumMet: false,
      byChannel: {
        ONLINE: { voters: 2, weight: 5 },
        IN_PERSON: { voters: 1, weight: 2 },
        PROXY: { voters: 1, weight: 1 },
      },
    });
    expect(ballots).toEqual({ counted: 4, annulled: 1, allBlank: 1 });
  });

  it("counts a revote after an annulment, but not an annulment without one", () => {
    expect(countsAsVoted({ votedAt: at, annulledAt: null, revoteAllowed: false })).toBe(true);
    expect(countsAsVoted({ votedAt: at, annulledAt: at, revoteAllowed: false })).toBe(false);
    expect(countsAsVoted({ votedAt: null, annulledAt: at, revoteAllowed: true })).toBe(false);
    expect(countsAsVoted({ votedAt: at, annulledAt: at, revoteAllowed: true })).toBe(true);
  });

  it("passes every cross-check when the tally and the ballots agree", () => {
    const { checks, checksOk } = computeResults(input());
    expect(checksOk).toBe(true);
    expect(checks.filter((c) => c.kind === "CANDIDATE_CHOICES")).toHaveLength(6);
    expect(checks.find((c) => c.kind === "BALLOTS_VOTERS")).toMatchObject({
      expected: 4,
      actual: 4,
      ok: true,
    });
    expect(checks.filter((c) => c.kind === "RACE_BALLOTS").map((c) => [c.label, c.actual])).toEqual([
      ["هیئت مدیره", 4],
      ["بازرس", 4],
    ]);
  });

  it("fails the ballots = voters check", () => {
    const { checks, checksOk } = computeResults(
      input({ ballots: { counted: 5, annulled: 1, allBlank: 1 } })
    );
    expect(checksOk).toBe(false);
    expect(checks.find((c) => c.kind === "BALLOTS_VOTERS")).toMatchObject({
      expected: 4,
      actual: 5,
      ok: false,
    });
  });

  it("fails the per-candidate check when the tally's ballots differ from the choices", () => {
    const base = input();
    const tallies = base.tallies.map((t) => (t.key === "c1" ? { ...t, ballots: 3 } : t));
    const { checks } = computeResults({ ...base, tallies });
    const bad = checks.filter((c) => !c.ok);
    expect(bad).toEqual([
      expect.objectContaining({
        kind: "CANDIDATE_CHOICES",
        candidateId: "c1",
        label: "مهدی رستگار",
        expected: 3,
        actual: 2,
      }),
    ]);
  });

  it("fails the per-race check when blank + chosen does not cover every ballot", () => {
    const base = input();
    const tallies = base.tallies.map((t) =>
      t.raceId === "r2" && t.key === "BLANK" ? { ...t, ballots: 1 } : t
    );
    const { checks } = computeResults({ ...base, tallies });
    expect(checks.filter((c) => !c.ok)).toEqual([
      expect.objectContaining({ kind: "RACE_BALLOTS", raceId: "r2", expected: 4, actual: 3 }),
    ]);
  });

  it("gives the same output every time", () => {
    const one = computeResults(input());
    const two = computeResults(input());
    expect(two).toEqual(one);
    // Whatever order the rows were read in.
    const shuffled = input();
    shuffled.tallies.reverse();
    shuffled.choices.reverse();
    shuffled.voters.reverse();
    expect(computeResults(shuffled)).toEqual(one);
  });
});

describe("getElectionResults", () => {
  const ELECTION = {
    id: "e1",
    title: "انتخابات هیئت مدیره",
    status: "CLOSED",
    weighting: "PER_UNIT",
    quorumPercent: 50,
    opensAt: at,
    closesAt: at,
    openedAt: at,
    closedAt: at,
    publishedAt: null,
  };

  function setUp(status = "CLOSED") {
    const base = input();
    mockDb.election.findUnique.mockResolvedValue({ ...ELECTION, status });
    mockDb.electionRace.findMany.mockResolvedValue(base.races);
    mockDb.electionTally.findMany.mockResolvedValue(base.tallies);
    mockDb.electionVoter.findMany.mockResolvedValue(
      base.voters.map((v, i) => ({
        id: `v${i}`,
        personName: `مالک ${i}`,
        plaques: [i],
        annulledBy: v.annulledAt ? "insp-1" : null,
        annulReason: v.annulledAt ? "کس دیگری با لینک رأی داد" : null,
        ...v,
      }))
    );
    mockDb.ballot.groupBy.mockResolvedValue([
      { annulled: false, blank: false, _count: { _all: 3 } },
      { annulled: false, blank: true, _count: { _all: 1 } },
      { annulled: true, blank: false, _count: { _all: 1 } },
    ]);
    mockDb.ballotChoice.findMany.mockResolvedValue(base.choices);
    mockDb.electionInspector.findMany.mockResolvedValue([
      { id: "insp-1", personName: "مهناز کریمی" },
    ]);
    mockDb.electionAccessLog.findFirst.mockResolvedValue({ meta: { actorName: "سمیرا احمدی" } });
    mockDb.electionAccessLog.findMany.mockResolvedValue([]);
  }

  it.each(["DRAFT", "OPEN", "CANCELLED"])("is refused while %s, before reading anything else", async (status) => {
    setUp(status);
    await expect(getElectionResults("e1")).rejects.toThrow(errorMSG.resultsHidden);
    expect(mockDb.electionTally.findMany).not.toHaveBeenCalled();
    expect(mockDb.ballotChoice.findMany).not.toHaveBeenCalled();
  });

  it("counts a closed election, leaving annulled ballots out", async () => {
    setUp();
    const results = await getElectionResults("e1");
    expect(results.ballots).toEqual({ counted: 4, annulled: 1, allBlank: 1 });
    expect(results.checksOk).toBe(true);
    expect(results.election.closedByName).toBe("سمیرا احمدی");
    expect(results.inspectors).toEqual(["مهناز کریمی"]);
    expect(mockDb.ballotChoice.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { ballot: { electionId: "e1", annulled: false } },
        orderBy: [{ ballot: { receiptCode: "asc" } }, { candidateId: "asc" }],
      })
    );
  });

  it("lists each annulment with the inspector's name, and no ballot", async () => {
    setUp();
    const results = await getElectionResults("e1");
    expect(results.annulments).toEqual([
      {
        voterId: "v5",
        personName: "مالک 5",
        plaques: [5],
        reason: "کس دیگری با لینک رأی داد",
        annulledAt: at,
        annulledBy: "مهناز کریمی",
        revoteAllowed: false,
        revoted: false,
      },
    ]);
    // Nothing that names a ballot leaves the count.
    expect(JSON.stringify(results)).not.toMatch(/"b[1-4]"/);
  });

  it("lists an annulment whose revote was used, from the new vote's log row, next to the row's own", async () => {
    setUp();
    const earlierAt = new Date(at.getTime() - 3600_000);
    mockDb.electionAccessLog.findMany.mockResolvedValue([
      { voterId: "v1", meta: { channel: "ONLINE" } },
      {
        voterId: "v5",
        meta: {
          channel: "ONLINE",
          earlierAnnulment: { annulledAt: earlierAt.toISOString(), annulledBy: "insp-1", annulReason: "اول" },
        },
      },
    ]);
    const results = await getElectionResults("e1");
    expect(mockDb.electionAccessLog.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { electionId: "e1", event: "BALLOT_CAST", voterId: { not: null } } })
    );
    expect(results.annulments).toEqual([
      {
        voterId: "v5",
        personName: "مالک 5",
        plaques: [5],
        reason: "اول",
        annulledAt: earlierAt,
        annulledBy: "مهناز کریمی",
        revoteAllowed: true,
        revoted: true,
      },
      expect.objectContaining({ voterId: "v5", annulledAt: at, revoteAllowed: false, revoted: false }),
    ]);
  });

  it("reads the same results twice", async () => {
    setUp();
    const one = await getElectionResults("e1");
    const two = await getElectionResults("e1");
    expect(two).toEqual(one);
  });

  it("is allowed once published", async () => {
    setUp("PUBLISHED");
    await expect(getElectionResults("e1")).resolves.toMatchObject({
      election: { status: "PUBLISHED" },
    });
  });
});
