import { Annulment, computeResults, CountVoter } from "@/server/elections/results";
import { buildMinutes } from "@/lib/election/minutes";
import { participationRows } from "@/lib/election/participation";
import { hasVoted, linkStatus, voteCounts } from "@/lib/election/linkStatus";
import { describeLogMeta } from "@/lib/election/logEvents";
import type { ParticipationVoter } from "@/server/elections/results";

// After annulments (ELEC-14) every reader of the voter rows must agree: the
// count, the participation list, the Send links status and the links' guard.
//
// Four owners, weight 1 each, one race with one seat:
// - A voted for c1;
// - B voted for c1, annulled without a revote: votedAt kept, off the tally;
// - C voted for c2, annulled with a revote (votedAt cleared), then voted for
//   c2 again on the new link: that vote cleared the annulment from the row
//   (it is in the new vote's BALLOT_CAST log row), so C is a plain vote;
// - D did the same as C, and then the new vote was annulled too, without a
//   revote: two ballots annulled, nothing of D's counts.
// The tally holds only what counts: c1 = A, c2 = C's new ballot.

const at = new Date("2027-01-12T16:30:00Z");
const earlier = new Date("2027-01-12T10:00:00Z");
const A = { votedAt: at, channel: "ONLINE", annulledAt: null, revoteAllowed: false } as const;
const B = { votedAt: at, channel: "ONLINE", annulledAt: at, revoteAllowed: false } as const;
const C = { votedAt: at, channel: "ONLINE", annulledAt: null, revoteAllowed: false } as const;
/** C between the annulment and the new vote. */
const C_PENDING = { votedAt: null, channel: null, annulledAt: earlier, revoteAllowed: true } as const;
const D = { votedAt: at, channel: "ONLINE", annulledAt: at, revoteAllowed: false } as const;

const count = (voters: CountVoter[], ballots: { counted: number; annulled: number }, c2 = 1) =>
  computeResults({
    quorumPercent: 50,
    races: [
      {
        id: "r1",
        title: "هیئت مدیره",
        seats: 1,
        alternates: 0,
        candidates: ["c1", "c2"].map((id) => ({
          id,
          personName: id,
          ownerName: id,
          isRepresentative: false,
          plaques: [],
          withdrawn: false,
        })),
      },
    ],
    tallies: [
      { raceId: "r1", key: "c1", weight: 1, ballots: 1 },
      { raceId: "r1", key: "c2", weight: c2, ballots: c2 },
      { raceId: "r1", key: "BLANK", weight: 0, ballots: 0 },
    ],
    voters,
    ballots: { ...ballots, allBlank: 0 },
    choices: [
      { ballotId: "a", candidateId: "c1" },
      ...(c2 ? [{ ballotId: "c-new", candidateId: "c2" }] : []),
    ],
  });

describe("results after annulments", () => {
  it("counts a revoted voter once and an annulled one not at all, and the cross-checks hold", () => {
    const results = count(
      [A, B, C].map((v) => ({ ...v, weight: 1 })),
      // A and C's new ballot count; B's and C's first are annulled.
      { counted: 2, annulled: 2 }
    );
    expect(results.turnout.votedVoters).toBe(2);
    expect(results.turnout.votedWeight).toBe(2);
    expect(results.checksOk).toBe(true);
  });

  it("does not count a revote that was annulled in turn, and still adds up", () => {
    const results = count(
      [A, B, C, D].map((v) => ({ ...v, weight: 1 })),
      // A and C's new ballot count; B's, C's first and both of D's are annulled.
      { counted: 2, annulled: 4 }
    );
    expect(results.turnout.votedVoters).toBe(2);
    expect(results.turnout.votedWeight).toBe(2);
    expect(results.checksOk).toBe(true);
  });

  it("does not count a revote that has not been used, and still adds up", () => {
    const results = count(
      [A, B, C_PENDING].map((v) => ({ ...v, weight: 1 })),
      { counted: 1, annulled: 2 },
      0
    );
    expect(results.turnout.votedVoters).toBe(1);
    expect(results.checksOk).toBe(true);
  });
});

describe("the voter row after annulments, read everywhere the same way", () => {
  const sent = { lastSentAt: null, firstOpenedAt: null };

  it.each([
    ["voted", A, true, true, "VOTED"],
    ["annulled, no revote", B, false, true, "ANNULLED"],
    ["annulled, revote not used yet", C_PENDING, false, false, "NOT_SENT"],
    ["annulled, voted again", C, true, true, "VOTED"],
    ["annulled, voted again, annulled again", D, false, true, "ANNULLED"],
  ] as const)("%s", (_label, voter, counts, noMoreLinks, status) => {
    expect(voteCounts(voter)).toBe(counts);
    expect(hasVoted(voter)).toBe(noMoreLinks);
    expect(linkStatus({ ...sent, ...voter })).toBe(status);
  });

  it("lists each in the participation file with its annulments", () => {
    const row = (id: string, name: string, v: object): ParticipationVoter => ({
      id,
      personName: name,
      plaques: [1],
      weight: 1,
      annulReason: null,
      earlierAnnulments: [],
      ...(v as Pick<ParticipationVoter, "votedAt" | "channel" | "annulledAt" | "revoteAllowed">),
    });
    const someoneElse = { annulledAt: earlier, annulReason: "کس دیگری با لینک رأی داد" };
    const rows = participationRows([
      row("a", "الف", A),
      row("b", "ب", { ...B, annulReason: "تقلب خود مالک" }),
      row("c", "پ", { ...C, earlierAnnulments: [someoneElse] }),
      row("d", "ت", { ...C_PENDING, annulReason: "کس دیگری با لینک رأی داد" }),
      row("e", "ث", { ...D, annulReason: "تقلب خود مالک", earlierAnnulments: [someoneElse] }),
    ]);
    expect(rows.map((r) => [r.personName, r.voted, r.annulled, r.annulReason])).toEqual([
      ["الف", "بله", "", ""],
      ["ب", "بله", "بله", "تقلب خود مالک"],
      ["پ", "بله", "بله، دوباره رأی داد", "کس دیگری با لینک رأی داد"],
      ["ت", "خیر", "بله، رأی مجدد مجاز", "کس دیگری با لینک رأی داد"],
      ["ث", "بله", "بله (2 بار)", "کس دیگری با لینک رأی داد | تقلب خود مالک"],
    ]);
  });

  it("lists every annulled ballot in the minutes, the revoted one marked", () => {
    const annulment = (over: Partial<Annulment>): Annulment => ({
      voterId: "d",
      personName: "ت",
      plaques: [4],
      reason: "کس دیگری با لینک رأی داد",
      annulledAt: earlier,
      annulledBy: "مهناز کریمی",
      revoteAllowed: true,
      revoted: true,
      ...over,
    });
    const counted = count(
      [A, B, C, D].map((v) => ({ ...v, weight: 1 })),
      { counted: 2, annulled: 4 }
    );
    const minutes = buildMinutes(
      {
        ...counted,
        election: {
          id: "e1",
          title: "انتخابات",
          status: "CLOSED",
          weighting: "PER_UNIT",
          quorumPercent: 50,
          opensAt: earlier,
          closesAt: at,
          openedAt: earlier,
          closedAt: at,
          closedByName: null,
          publishedAt: null,
        },
        inspectors: ["مهناز کریمی"],
        // What getElectionResults lists: B's; C's and D's first (from the
        // log); D's second (on the row).
        annulments: [
          annulment({ voterId: "c", personName: "پ" }),
          annulment({}),
          annulment({ voterId: "b", personName: "ب", annulledAt: at, revoteAllowed: false, revoted: false }),
          annulment({ annulledAt: at, revoteAllowed: false, revoted: false, reason: "تقلب خود مالک" }),
        ],
      },
      at
    );
    const table = minutes.tables.find((t) => t.head?.[0] === "مالک")!;
    expect(table.rows.map((r) => [r[0], r[4]])).toEqual([
      ["پ", "مجاز، دوباره رأی داد"],
      ["ت", "مجاز، دوباره رأی داد"],
      ["ب", "مجاز نیست"],
      ["ت", "مجاز نیست"],
    ]);
    // As many as the annulled ballots.
    expect(table.rows).toHaveLength(counted.ballots.annulled);
  });
});

describe("the log's words for the inspector events", () => {
  it("never shows anything sealed or moved", () => {
    const text = describeLogMeta("VOTE_ANNULLED", {
      reason: "دلیل",
      revoteAllowed: true,
      tokenVersion: 2,
      moved: { evidence: { ia: "v1.SEALED" }, sealedBallot: { ia: "v1.SEALED" }, ballotCheck: "abc" },
    });
    expect(text).toBe("دلیل · رأی مجدد مجاز · لینک جدید (نسخه‌ی ۲)");
    expect(describeLogMeta("VOTE_RESTORED", { annulReason: "دلیل", linkCancelled: true })).toBe(
      "ابطال: دلیل · لینک جدید باطل شد"
    );
    expect(describeLogMeta("EVIDENCE_OPENED", { copies: 2, sealedPrevious: "v1.SEALED" })).not.toContain(
      "SEALED"
    );
  });
});
