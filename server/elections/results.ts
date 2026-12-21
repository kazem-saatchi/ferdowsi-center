// The count (ELEC-09): results per race, turnout against quorum and the
// cross-checks, read once the election is closed. Reads only: closing and the
// shuffle are in elections.ts.
//
// Where each number comes from:
// - weights: only ElectionTally. Ballots carry no weight (a weight would point
//   to its voter), so the weighted totals cannot be recomputed from them;
// - ballot counts: the tally's `ballots` column, checked against the Ballot
//   and BallotChoice rows (the cross-checks);
// - turnout: the frozen voter roll.
// Annulled ballots are already off the tally (ELEC-14) and are left out of
// every count and check here.
//
// Ballot secrecy: the ballots are read only to be counted. Nothing about a
// single ballot leaves this module, and the voters are read for turnout and
// the annulments, never next to a ballot.

import { db } from "@/lib/db";
import { ElectionStatus, VoteChannel, VoteWeighting } from "@prisma/client";
import { errorMSG } from "@/utils/messages";
import { BLANK_TALLY_KEY } from "@/lib/election/tally";
import { EarlierAnnulment, earlierAnnulmentOf, voteCounts } from "@/lib/election/linkStatus";

/** The statuses whose results may be read. While OPEN they are hidden from
 *  everyone, admins included; a cancelled election is never counted. */
export const RESULT_STATUSES: readonly ElectionStatus[] = ["CLOSED", "PUBLISHED"];

export type Outcome = "ELECTED" | "ALTERNATE" | "TIE" | "OTHER";
export type TieBoundary = "SEAT" | "ALTERNATE";

export interface CandidateResult {
  candidateId: string;
  personName: string;
  ownerName: string;
  isRepresentative: boolean;
  plaques: number[];
  weight: number;
  ballots: number;
  /** Competition rank: equal weights share a rank (1, 2, 2, 4). 0 for a
   *  withdrawn candidate, who is not ranked. */
  rank: number;
  /** Share of the weight that voted. */
  share: number;
  /** ELECTED and ALTERNATE by position; TIE when the candidate is in a group
   *  of equal weights that a boundary cuts through, so the position decides
   *  nothing. */
  outcome: Outcome;
  ties: TieBoundary[];
}

export interface TieFlag {
  boundary: TieBoundary;
  weight: number;
  candidateIds: string[];
  names: string[];
  /** How many of the tied candidates the places on this side of the
   *  boundary can take. */
  places: number;
}

export interface RaceResult {
  raceId: string;
  title: string;
  seats: number;
  alternates: number;
  ranked: CandidateResult[];
  /** Withdrawn candidates: not ranked, shown apart, with what they had. */
  withdrawn: CandidateResult[];
  blank: { weight: number; ballots: number };
  /** Counted ballots with at least one choice in this race. */
  ballotsWithChoice: number;
  ties: TieFlag[];
}

export interface ChannelCount {
  voters: number;
  weight: number;
}

export interface Turnout {
  voters: number;
  votedVoters: number;
  totalWeight: number;
  votedWeight: number;
  quorumPercent: number;
  quorumWeight: number;
  quorumMet: boolean;
  byChannel: Record<VoteChannel, ChannelCount>;
}

export type CheckKind = "BALLOTS_VOTERS" | "CANDIDATE_CHOICES" | "RACE_BALLOTS";

export interface CrossCheck {
  kind: CheckKind;
  raceId?: string;
  candidateId?: string;
  /** The candidate's name or the race's title; empty for BALLOTS_VOTERS. */
  label: string;
  /** What the ballots should add up to (the voters who voted, a tally). */
  expected: number;
  /** What the ballots add up to. */
  actual: number;
  ok: boolean;
}

export interface BallotCounts {
  /** Not annulled: the ballots that count. */
  counted: number;
  annulled: number;
  /** Counted ballots blank in every race. */
  allBlank: number;
}

export interface CountedResults {
  turnout: Turnout;
  ballots: BallotCounts;
  races: RaceResult[];
  checks: CrossCheck[];
  checksOk: boolean;
}

export interface Annulment {
  voterId: string;
  personName: string;
  plaques: number[];
  reason: string | null;
  annulledAt: Date | null;
  /** The inspector's name. */
  annulledBy: string | null;
  revoteAllowed: boolean;
  /** Voted again on a new link since. */
  revoted: boolean;
}

/** Every annulment whose revote was used, by voter, oldest first. The cast
 *  moved each off the voter row into the new vote's BALLOT_CAST row; none
 *  of them can be restored any more, so each stands for good. Only the log
 *  rows of votes are read, and only their meta. */
export async function readEarlierAnnulments(
  electionId: string
): Promise<Map<string, EarlierAnnulment[]>> {
  const rows = await db.electionAccessLog.findMany({
    where: { electionId, event: "BALLOT_CAST", voterId: { not: null } },
    select: { voterId: true, meta: true },
    orderBy: { at: "asc" },
  });
  const byVoter = new Map<string, EarlierAnnulment[]>();
  for (const row of rows) {
    const earlier = row.voterId ? earlierAnnulmentOf(row.meta) : null;
    if (!earlier) continue;
    byVoter.set(row.voterId!, [...(byVoter.get(row.voterId!) ?? []), earlier]);
  }
  return byVoter;
}

export interface ElectionResults extends CountedResults {
  election: {
    id: string;
    title: string;
    status: ElectionStatus;
    weighting: VoteWeighting;
    quorumPercent: number;
    opensAt: Date;
    closesAt: Date;
    openedAt: Date | null;
    closedAt: Date | null;
    closedByName: string | null;
    publishedAt: Date | null;
  };
  inspectors: string[];
  annulments: Annulment[];
}

//------------------------------------------------------------------------------
// The count itself: a pure function of what was read

export interface CountCandidate {
  id: string;
  personName: string;
  ownerName: string;
  isRepresentative: boolean;
  plaques: number[];
  withdrawn: boolean;
}

export interface CountVoter {
  weight: number;
  votedAt: Date | null;
  channel: VoteChannel | null;
  annulledAt: Date | null;
  revoteAllowed: boolean;
}

export interface CountInput {
  quorumPercent: number;
  /** In ballot order. */
  races: {
    id: string;
    title: string;
    seats: number;
    alternates: number;
    candidates: CountCandidate[];
  }[];
  tallies: { raceId: string; key: string; weight: number; ballots: number }[];
  voters: CountVoter[];
  ballots: BallotCounts;
  /** BallotChoice rows of the counted (not annulled) ballots. */
  choices: { ballotId: string; candidateId: string }[];
}

/** Weights are floats (square metres in BY_AREA), summed by Postgres in
 *  whatever order the ballots came. Rounded before comparing, so 12.1 + 37.4
 *  and 37.4 + 12.1 are the same weight and a tie is seen as one. */
export function roundWeight(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/** Whether a voter's vote counts now: they voted, and it was not annulled.
 *  A vote on the new link after an annulment with a revote clears the
 *  annulment, so it counts like any other (see voteCounts). */
export function countsAsVoted(
  voter: Pick<CountVoter, "votedAt" | "annulledAt" | "revoteAllowed">
): boolean {
  return voteCounts(voter);
}

const CHANNELS: readonly VoteChannel[] = ["ONLINE", "IN_PERSON", "PROXY"];

export function countTurnout(voters: CountVoter[], quorumPercent: number): Turnout {
  const byChannel = Object.fromEntries(
    CHANNELS.map((channel) => [channel, { voters: 0, weight: 0 }])
  ) as Record<VoteChannel, ChannelCount>;
  let totalWeight = 0;
  let votedWeight = 0;
  let votedVoters = 0;
  for (const voter of voters) {
    totalWeight += voter.weight;
    if (!countsAsVoted(voter)) continue;
    votedVoters++;
    votedWeight += voter.weight;
    if (voter.channel) {
      byChannel[voter.channel].voters++;
      byChannel[voter.channel].weight += voter.weight;
    }
  }
  for (const channel of CHANNELS) {
    byChannel[channel].weight = roundWeight(byChannel[channel].weight);
  }
  totalWeight = roundWeight(totalWeight);
  votedWeight = roundWeight(votedWeight);
  const quorumWeight = roundWeight((totalWeight * quorumPercent) / 100);
  return {
    voters: voters.length,
    votedVoters,
    totalWeight,
    votedWeight,
    quorumPercent,
    quorumWeight,
    quorumMet: votedWeight >= quorumWeight,
    byChannel,
  };
}

/** Heaviest first. Equal weights in a fixed order (name, then id) so the
 *  list reads the same every time; the order among them decides nothing,
 *  since a tie at a boundary is flagged, not resolved. */
function byWeight(a: CandidateResult, b: CandidateResult): number {
  return (
    b.weight - a.weight ||
    a.personName.localeCompare(b.personName, "fa") ||
    (a.candidateId < b.candidateId ? -1 : a.candidateId > b.candidateId ? 1 : 0)
  );
}

/** Ranks a race's candidates who did not withdraw, gives each an outcome and
 *  flags every group of equal weights that the seat or the alternate
 *  boundary cuts through. */
export function rankRace(
  candidates: CandidateResult[],
  seats: number,
  alternates: number
): { ranked: CandidateResult[]; ties: TieFlag[] } {
  const ranked = [...candidates].sort(byWeight);
  const boundaries: { boundary: TieBoundary; at: number }[] = [{ boundary: "SEAT", at: seats }];
  if (alternates > 0) boundaries.push({ boundary: "ALTERNATE", at: seats + alternates });

  const ties: TieFlag[] = [];
  let start = 0;
  while (start < ranked.length) {
    let end = start;
    while (end + 1 < ranked.length && ranked[end + 1].weight === ranked[start].weight) end++;
    for (let i = start; i <= end; i++) ranked[i].rank = start + 1;
    for (const { boundary, at } of boundaries) {
      if (start < at && end >= at) {
        const group = ranked.slice(start, end + 1);
        ties.push({
          boundary,
          weight: ranked[start].weight,
          candidateIds: group.map((c) => c.candidateId),
          names: group.map((c) => c.personName),
          places: at - start,
        });
        for (const c of group) c.ties.push(boundary);
      }
    }
    start = end + 1;
  }

  ranked.forEach((c, i) => {
    c.outcome = c.ties.length
      ? "TIE"
      : i < seats
        ? "ELECTED"
        : i < seats + alternates
          ? "ALTERNATE"
          : "OTHER";
  });
  return { ranked, ties };
}

/** The whole count, from what countElection read. The same input always gives
 *  the same output. */
export function computeResults(input: CountInput): CountedResults {
  const turnout = countTurnout(input.voters, input.quorumPercent);

  const tallyBy = new Map(input.tallies.map((t) => [`${t.raceId}|${t.key}`, t]));
  const raceOf = new Map<string, string>();
  for (const race of input.races) for (const c of race.candidates) raceOf.set(c.id, race.id);

  const choiceCount = new Map<string, number>();
  const ballotsByRace = new Map<string, Set<string>>();
  for (const choice of input.choices) {
    choiceCount.set(choice.candidateId, (choiceCount.get(choice.candidateId) ?? 0) + 1);
    const raceId = raceOf.get(choice.candidateId);
    if (!raceId) continue;
    const set = ballotsByRace.get(raceId) ?? new Set<string>();
    set.add(choice.ballotId);
    ballotsByRace.set(raceId, set);
  }

  const checks: CrossCheck[] = [
    {
      kind: "BALLOTS_VOTERS",
      label: "",
      expected: turnout.votedVoters,
      actual: input.ballots.counted,
      ok: turnout.votedVoters === input.ballots.counted,
    },
  ];

  const races: RaceResult[] = input.races.map((race) => {
    const results = race.candidates.map((c): CandidateResult => {
      const tally = tallyBy.get(`${race.id}|${c.id}`);
      const weight = roundWeight(tally?.weight ?? 0);
      return {
        candidateId: c.id,
        personName: c.personName,
        ownerName: c.ownerName,
        isRepresentative: c.isRepresentative,
        plaques: c.plaques,
        weight,
        ballots: tally?.ballots ?? 0,
        rank: 0,
        share: turnout.votedWeight > 0 ? weight / turnout.votedWeight : 0,
        outcome: "OTHER",
        ties: [],
      };
    });

    // Every candidate, withdrawn ones too: their choices are still on the
    // ballots cast before they withdrew.
    for (const c of results) {
      const actual = choiceCount.get(c.candidateId) ?? 0;
      checks.push({
        kind: "CANDIDATE_CHOICES",
        raceId: race.id,
        candidateId: c.candidateId,
        label: c.personName,
        expected: c.ballots,
        actual,
        ok: c.ballots === actual,
      });
    }

    const blankTally = tallyBy.get(`${race.id}|${BLANK_TALLY_KEY}`);
    const blank = { weight: roundWeight(blankTally?.weight ?? 0), ballots: blankTally?.ballots ?? 0 };
    const ballotsWithChoice = ballotsByRace.get(race.id)?.size ?? 0;
    checks.push({
      kind: "RACE_BALLOTS",
      raceId: race.id,
      label: race.title,
      expected: input.ballots.counted,
      actual: blank.ballots + ballotsWithChoice,
      ok: blank.ballots + ballotsWithChoice === input.ballots.counted,
    });

    const withdrawnIds = new Set(race.candidates.filter((c) => c.withdrawn).map((c) => c.id));
    const { ranked, ties } = rankRace(
      results.filter((c) => !withdrawnIds.has(c.candidateId)),
      race.seats,
      race.alternates
    );
    return {
      raceId: race.id,
      title: race.title,
      seats: race.seats,
      alternates: race.alternates,
      ranked,
      withdrawn: results.filter((c) => withdrawnIds.has(c.candidateId)).sort(byWeight),
      blank,
      ballotsWithChoice,
      ties,
    };
  });

  return {
    turnout,
    ballots: input.ballots,
    races,
    checks,
    checksOk: checks.every((check) => check.ok),
  };
}

//------------------------------------------------------------------------------
// Reading it

/** The results of a closed election, for the Results tab and the minutes.
 *  Refused unless CLOSED or PUBLISHED, here on the server. */
export async function getElectionResults(electionId: string): Promise<ElectionResults> {
  const election = await db.election.findUnique({ where: { id: electionId } });
  if (!election) throw new Error(errorMSG.electionNotFound);
  if (!RESULT_STATUSES.includes(election.status)) throw new Error(errorMSG.resultsHidden);

  const [races, tallies, voters, ballotGroups, choices, inspectors, closedLog, earlier] = await Promise.all([
    db.electionRace.findMany({
      where: { electionId },
      orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
      select: {
        id: true,
        title: true,
        seats: true,
        alternates: true,
        candidates: {
          select: {
            id: true,
            personName: true,
            ownerName: true,
            isRepresentative: true,
            plaques: true,
            withdrawn: true,
          },
          orderBy: [{ sortOrder: "asc" }, { personName: "asc" }],
        },
      },
    }),
    db.electionTally.findMany({
      where: { race: { electionId } },
      select: { raceId: true, key: true, weight: true, ballots: true },
    }),
    db.electionVoter.findMany({
      where: { electionId },
      select: {
        id: true,
        personName: true,
        plaques: true,
        weight: true,
        votedAt: true,
        channel: true,
        annulledAt: true,
        annulledBy: true,
        annulReason: true,
        revoteAllowed: true,
      },
      orderBy: { personName: "asc" },
    }),
    db.ballot.groupBy({
      by: ["annulled", "blank"],
      where: { electionId },
      _count: { _all: true },
    }),
    // Counted only. Ordered by receipt code like every read of ballots; the
    // ballot ids stay in this function.
    db.ballotChoice.findMany({
      where: { ballot: { electionId, annulled: false } },
      select: { ballotId: true, candidateId: true },
      orderBy: [{ ballot: { receiptCode: "asc" } }, { candidateId: "asc" }],
    }),
    db.electionInspector.findMany({
      where: { electionId },
      select: { id: true, personName: true },
      orderBy: { personName: "asc" },
    }),
    db.electionAccessLog.findFirst({
      where: { electionId, event: "ELECTION_CLOSED" },
      select: { meta: true },
      orderBy: { at: "desc" },
    }),
    readEarlierAnnulments(electionId),
  ]);

  const ballots: BallotCounts = { counted: 0, annulled: 0, allBlank: 0 };
  for (const group of ballotGroups) {
    const n = group._count._all;
    if (group.annulled) ballots.annulled += n;
    else {
      ballots.counted += n;
      if (group.blank) ballots.allBlank += n;
    }
  }

  const counted = computeResults({
    quorumPercent: election.quorumPercent,
    races,
    tallies,
    voters,
    ballots,
    choices,
  });

  const inspectorName = new Map(inspectors.map((i) => [i.id, i.personName]));
  const nameOf = (id: string | null) => (id ? inspectorName.get(id) ?? null : null);
  // The annulment on each voter row now, and every earlier one whose revote
  // was used (from the log). A voter annulled, revoted and annulled again is
  // listed twice: two ballots were annulled.
  const annulments: Annulment[] = voters
    .flatMap((v): Annulment[] => [
      ...(earlier.get(v.id) ?? []).map((a) => ({
        voterId: v.id,
        personName: v.personName,
        plaques: v.plaques,
        reason: a.annulReason,
        annulledAt: a.annulledAt,
        annulledBy: nameOf(a.annulledBy),
        revoteAllowed: true,
        revoted: true,
      })),
      ...(v.annulledAt !== null
        ? [
            {
              voterId: v.id,
              personName: v.personName,
              plaques: v.plaques,
              reason: v.annulReason,
              annulledAt: v.annulledAt,
              annulledBy: nameOf(v.annulledBy),
              revoteAllowed: v.revoteAllowed,
              revoted: v.revoteAllowed && v.votedAt !== null,
            },
          ]
        : []),
    ])
    .sort((a, b) => (a.annulledAt?.getTime() ?? 0) - (b.annulledAt?.getTime() ?? 0));

  const closedMeta = (closedLog?.meta ?? {}) as { actorName?: unknown };
  return {
    election: {
      id: election.id,
      title: election.title,
      status: election.status,
      weighting: election.weighting,
      quorumPercent: election.quorumPercent,
      opensAt: election.opensAt,
      closesAt: election.closesAt,
      openedAt: election.openedAt,
      closedAt: election.closedAt,
      closedByName: typeof closedMeta.actorName === "string" ? closedMeta.actorName : null,
      publishedAt: election.publishedAt,
    },
    inspectors: inspectors.map((i) => i.personName),
    annulments,
    ...counted,
  };
}

//------------------------------------------------------------------------------
// Participation (ELEC-11): who voted, never what

export interface ParticipationVoter {
  id: string;
  personName: string;
  plaques: number[];
  weight: number;
  votedAt: Date | null;
  channel: VoteChannel | null;
  annulledAt: Date | null;
  annulReason: string | null;
  revoteAllowed: boolean;
  /** Annulments whose revote was used, oldest first (readEarlierAnnulments):
   *  no longer on the row, which now holds the vote cast after them. */
  earlierAnnulments: { annulledAt: Date | null; annulReason: string | null }[];
}

/** Every voter of the frozen roll with whether, how and when they voted, for
 *  the participation Excel. Nothing here comes from a ballot. Admins see the
 *  same on the Voters tab during voting, so only a draft (no roll yet) is
 *  refused. */
export async function listParticipation(electionId: string): Promise<ParticipationVoter[]> {
  const election = await db.election.findUnique({
    where: { id: electionId },
    select: { status: true },
  });
  if (!election) throw new Error(errorMSG.electionNotFound);
  if (election.status === "DRAFT") throw new Error(errorMSG.electionNotStarted);
  const [voters, earlier] = await Promise.all([
    db.electionVoter.findMany({
      where: { electionId },
      select: {
        id: true,
        personName: true,
        plaques: true,
        weight: true,
        votedAt: true,
        channel: true,
        annulledAt: true,
        annulReason: true,
        revoteAllowed: true,
      },
      orderBy: { personName: "asc" },
    }),
    readEarlierAnnulments(electionId),
  ]);
  return voters.map((voter) => ({
    ...voter,
    earlierAnnulments: (earlier.get(voter.id) ?? []).map((a) => ({
      annulledAt: a.annulledAt,
      annulReason: a.annulReason,
    })),
  }));
}
