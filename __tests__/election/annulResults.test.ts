import { computeResults, CountVoter } from "@/server/elections/results";
import { participationRows } from "@/lib/election/participation";
import { hasVoted, linkStatus, voteCounts } from "@/lib/election/linkStatus";
import { describeLogMeta } from "@/lib/election/logEvents";
import type { ParticipationVoter } from "@/server/elections/results";

// After annulments (ELEC-14) every reader of the voter rows must agree: the
// count, the participation list, the Send links status and the links' guard.
//
// Three owners, weight 1 each, one race with one seat:
// - A voted for c1;
// - B voted for c1, annulled without a revote: votedAt kept, off the tally;
// - C voted for c2, annulled with a revote (votedAt cleared), then voted for
//   c2 again on the new link: votedAt is the new vote's.
// The tally holds only what counts: c1 = A, c2 = C's new ballot.

const at = new Date("2027-01-12T16:30:00Z");
const A = { votedAt: at, channel: "ONLINE", annulledAt: null, revoteAllowed: false } as const;
const B = { votedAt: at, channel: "ONLINE", annulledAt: at, revoteAllowed: false } as const;
const C = { votedAt: at, channel: "ONLINE", annulledAt: at, revoteAllowed: true } as const;
/** C between the annulment and the new vote. */
const C_PENDING = { ...C, votedAt: null, channel: null } as const;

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
  ] as const)("%s", (_label, voter, counts, noMoreLinks, status) => {
    expect(voteCounts(voter)).toBe(counts);
    expect(hasVoted(voter)).toBe(noMoreLinks);
    expect(linkStatus({ ...sent, ...voter })).toBe(status);
  });

  it("lists each in the participation file with its annulment", () => {
    const row = (id: string, name: string, v: object): ParticipationVoter => ({
      id,
      personName: name,
      plaques: [1],
      weight: 1,
      annulReason: null,
      ...(v as Pick<ParticipationVoter, "votedAt" | "channel" | "annulledAt" | "revoteAllowed">),
    });
    const rows = participationRows([
      row("a", "الف", A),
      row("b", "ب", { ...B, annulReason: "تقلب خود مالک" }),
      row("c", "پ", { ...C, annulReason: "کس دیگری با لینک رأی داد" }),
      row("d", "ت", { ...C_PENDING, annulReason: "کس دیگری با لینک رأی داد" }),
    ]);
    expect(rows.map((r) => [r.personName, r.voted, r.annulled, r.annulReason])).toEqual([
      ["الف", "بله", "", ""],
      ["ب", "بله", "بله", "تقلب خود مالک"],
      ["پ", "بله", "بله، دوباره رأی داد", "کس دیگری با لینک رأی داد"],
      ["ت", "خیر", "بله، رأی مجدد مجاز", "کس دیگری با لینک رأی داد"],
    ]);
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
