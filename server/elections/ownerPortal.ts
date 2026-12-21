// The owner portal's election pages (ELEC-10): the list, one election's page,
// the news items and the receipt check. Read only, for any signed-in person
// (handleServerAction without `allow`), so everything here is built from a
// whitelist of fields: nothing is spread from a row or from the admin count.
//
// What an owner never gets, whatever the status:
// - a receipt code together with anything a ballot holds (choices, blank or
//   not) or anything that would point to its voter (weight, time, channel).
//   The receipt check answers only «شمارش شد», «باطل شده» or «این کد یافت
//   نشد» (README, "Receipt codes"): a code that showed the choices would let
//   a voter prove their vote to whoever bought or pressured it;
// - the time, channel or device of anyone's vote, the voter ids, the
//   annulment reasons and inspectors (those go in the minutes);
// - anything at all of a DRAFT election, and any result before PUBLISHED.

import { db } from "@/lib/db";
import type { ElectionStatus, Role, VoteWeighting } from "@prisma/client";
import { ReceiptLookupData, receiptLookupSchema } from "@/schema/electionSchema";
import { parseOrThrow } from "@/server/validation";
import { errorMSG } from "@/utils/messages";
import { ADMIN_PANEL_ROLES, hasRole, WRITE_ROLES } from "@/utils/permissions";
import { voteCounts } from "@/lib/election/linkStatus";
import {
  formatReceiptCode,
  isReceiptCode,
  normalizeReceiptCode,
  ReceiptStatus,
} from "@/lib/election/receipt";
import { byBallotOrder } from "./queries";
import { CandidateResult, getElectionResults, RaceResult, TieFlag } from "./results";

/** What owners may see of an election at all: from opening on. */
export const OWNER_STATUSES: readonly ElectionStatus[] = ["OPEN", "CLOSED", "PUBLISHED", "CANCELLED"];

//------------------------------------------------------------------------------
// The list and the news

export interface OwnerElectionRow {
  id: string;
  title: string;
  status: ElectionStatus;
  opensAt: Date;
  closesAt: Date;
  publishedAt: Date | null;
}

/** Every election owners may see, newest voting period first. */
export async function listOwnerElections(): Promise<OwnerElectionRow[]> {
  const rows = await db.election.findMany({
    where: { status: { in: [...OWNER_STATUSES] } },
    select: { id: true, title: true, status: true, opensAt: true, closesAt: true, publishedAt: true },
    orderBy: { opensAt: "desc" },
  });
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    status: row.status,
    opensAt: row.opensAt,
    closesAt: row.closesAt,
    publishedAt: row.publishedAt,
  }));
}

export interface ElectionNewsItem {
  electionId: string;
  title: string;
  publishedAt: Date;
}

/** The owner portal's news page: one item per published election, newest
 *  first. There is no stored news model in the app (the news page was a
 *  placeholder), so publishing posts by setting the status and publishedAt,
 *  and the news is read from there. */
export async function listElectionNews(): Promise<ElectionNewsItem[]> {
  const rows = await db.election.findMany({
    where: { status: "PUBLISHED", publishedAt: { not: null } },
    select: { id: true, title: true, publishedAt: true },
    orderBy: { publishedAt: "desc" },
  });
  return rows.map((row) => ({
    electionId: row.id,
    title: row.title,
    publishedAt: row.publishedAt as Date,
  }));
}

//------------------------------------------------------------------------------
// One election's page

export interface OwnerElectionBase {
  id: string;
  title: string;
  description: string | null;
  status: ElectionStatus;
  weighting: VoteWeighting;
  quorumPercent: number;
  opensAt: Date;
  closesAt: Date;
  publishedAt: Date | null;
  /** Whether the viewer may open this election in the admin panel: ADMIN,
   *  or MANAGER once published. Only decides whether a link shows. */
  adminLink: boolean;
}

export interface OwnerCandidate {
  id: string;
  personName: string;
  ownerName: string;
  isRepresentative: boolean;
  plaques: number[];
  bio: string | null;
  statement: string | null;
  withdrawn: boolean;
}

export interface OwnerRace {
  id: string;
  title: string;
  seats: number;
  alternates: number;
  maxChoices: number;
  candidates: OwnerCandidate[];
}

export interface OwnerTurnout {
  voters: number;
  votedVoters: number;
  totalWeight: number;
  votedWeight: number;
  quorumPercent: number;
  quorumWeight: number;
  quorumMet: boolean;
}

export interface OwnerParticipant {
  personName: string;
  plaques: number[];
  /** «رأی باطل شده»: the vote was annulled and does not count. */
  annulled: boolean;
}

export interface OwnerResults {
  turnout: OwnerTurnout;
  ballots: { counted: number; annulled: number; allBlank: number };
  races: RaceResult[];
}

export type OwnerElectionView =
  | { phase: "CANDIDATES"; election: OwnerElectionBase; races: OwnerRace[] }
  | { phase: "AWAITING"; election: OwnerElectionBase }
  | {
      phase: "PUBLISHED";
      election: OwnerElectionBase;
      results: OwnerResults;
      participation: OwnerParticipant[];
    }
  | { phase: "CANCELLED"; election: OwnerElectionBase; reason: string | null };

/** One election as owners see it:
 *  - OPEN: the candidates and the voting period (also once the time is up
 *    but the admin has not closed it yet; the page says so);
 *  - CLOSED: only that results come after publishing;
 *  - PUBLISHED: results per race, turnout and who took part;
 *  - CANCELLED: the reason.
 *  A DRAFT is not found. */
export async function getOwnerElection(
  electionId: string,
  viewerRole: Role | null | undefined
): Promise<OwnerElectionView> {
  if (typeof electionId !== "string" || !electionId) throw new Error(errorMSG.electionNotFound);
  const row = await db.election.findUnique({ where: { id: electionId } });
  if (!row || !OWNER_STATUSES.includes(row.status)) throw new Error(errorMSG.electionNotFound);

  const election: OwnerElectionBase = {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    weighting: row.weighting,
    quorumPercent: row.quorumPercent,
    opensAt: row.opensAt,
    closesAt: row.closesAt,
    publishedAt: row.status === "PUBLISHED" ? row.publishedAt : null,
    adminLink:
      hasRole(viewerRole, WRITE_ROLES) ||
      (hasRole(viewerRole, ADMIN_PANEL_ROLES) && row.status === "PUBLISHED"),
  };

  switch (row.status) {
    case "OPEN":
      return { phase: "CANDIDATES", election, races: await ownerRaces(row.id) };
    case "CLOSED":
      return { phase: "AWAITING", election };
    case "CANCELLED":
      return { phase: "CANCELLED", election, reason: await cancelReason(row.id) };
    default: {
      const [counted, participation] = await Promise.all([
        getElectionResults(row.id),
        ownerParticipation(row.id),
      ]);
      return {
        phase: "PUBLISHED",
        election,
        results: {
          turnout: {
            voters: counted.turnout.voters,
            votedVoters: counted.turnout.votedVoters,
            totalWeight: counted.turnout.totalWeight,
            votedWeight: counted.turnout.votedWeight,
            quorumPercent: counted.turnout.quorumPercent,
            quorumWeight: counted.turnout.quorumWeight,
            quorumMet: counted.turnout.quorumMet,
          },
          ballots: {
            counted: counted.ballots.counted,
            annulled: counted.ballots.annulled,
            allBlank: counted.ballots.allBlank,
          },
          races: counted.races.map(ownerRaceResult),
        },
        participation,
      };
    }
  }
}

async function ownerRaces(electionId: string): Promise<OwnerRace[]> {
  const races = await db.electionRace.findMany({
    where: { electionId },
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
    select: {
      id: true,
      title: true,
      seats: true,
      alternates: true,
      maxChoices: true,
      candidates: {
        select: {
          id: true,
          personName: true,
          ownerName: true,
          isRepresentative: true,
          plaques: true,
          bio: true,
          statement: true,
          withdrawn: true,
          sortOrder: true,
        },
      },
    },
  });
  return races.map((race) => ({
    id: race.id,
    title: race.title,
    seats: race.seats,
    alternates: race.alternates,
    maxChoices: race.maxChoices,
    candidates: byBallotOrder(race.candidates).map((c) => ({
      id: c.id,
      personName: c.personName,
      ownerName: c.ownerName,
      isRepresentative: c.isRepresentative,
      plaques: c.plaques,
      bio: c.bio,
      statement: c.statement,
      withdrawn: c.withdrawn,
    })),
  }));
}

async function cancelReason(electionId: string): Promise<string | null> {
  const log = await db.electionAccessLog.findFirst({
    where: { electionId, event: "ELECTION_CANCELLED" },
    select: { meta: true },
    orderBy: { at: "desc" },
  });
  const reason = (log?.meta as { reason?: unknown } | null)?.reason;
  return typeof reason === "string" && reason ? reason : null;
}

const candidateResult = (c: CandidateResult): CandidateResult => ({
  candidateId: c.candidateId,
  personName: c.personName,
  ownerName: c.ownerName,
  isRepresentative: c.isRepresentative,
  plaques: c.plaques,
  weight: c.weight,
  ballots: c.ballots,
  rank: c.rank,
  share: c.share,
  outcome: c.outcome,
  ties: [...c.ties],
});

const tieFlag = (t: TieFlag): TieFlag => ({
  boundary: t.boundary,
  weight: t.weight,
  candidateIds: [...t.candidateIds],
  names: [...t.names],
  places: t.places,
});

/** A race of the count, field by field: totals only, as on the Results tab. */
function ownerRaceResult(race: RaceResult): RaceResult {
  return {
    raceId: race.raceId,
    title: race.title,
    seats: race.seats,
    alternates: race.alternates,
    ranked: race.ranked.map(candidateResult),
    withdrawn: race.withdrawn.map(candidateResult),
    blank: { weight: race.blank.weight, ballots: race.blank.ballots },
    ballotsWithChoice: race.ballotsWithChoice,
    ties: race.ties.map(tieFlag),
  };
}

/** Who took part: name and plaques of everyone who voted, by name. A vote
 *  annulled and not replaced by a revote is marked; no time, channel, weight
 *  or reason. */
export async function ownerParticipation(electionId: string): Promise<OwnerParticipant[]> {
  const voters = await db.electionVoter.findMany({
    where: {
      electionId,
      OR: [{ votedAt: { not: null } }, { annulledAt: { not: null } }],
    },
    select: { personName: true, plaques: true, votedAt: true, annulledAt: true, revoteAllowed: true },
    orderBy: { personName: "asc" },
  });
  return voters
    .map((voter) => ({
      personName: voter.personName,
      plaques: [...voter.plaques],
      annulled: voter.annulledAt !== null && !voteCounts(voter),
    }))
    .sort((a, b) => a.personName.localeCompare(b.personName, "fa"));
}

//------------------------------------------------------------------------------
// The receipt check

async function assertPublished(electionId: string): Promise<void> {
  const election = await db.election.findUnique({
    where: { id: electionId },
    select: { status: true },
  });
  if (!election || !OWNER_STATUSES.includes(election.status)) {
    throw new Error(errorMSG.electionNotFound);
  }
  if (election.status !== "PUBLISHED") throw new Error(errorMSG.receiptsNotPublished);
}

/** Whether a receipt code of this election was counted or annulled, after
 *  publishing only. The answer is the status and the code as read back,
 *  nothing else: not the choices, not whether the ballot was blank, no
 *  weight and no time. A code of another election is "not found", like a
 *  code that does not exist. */
export async function lookupReceipt(
  data: ReceiptLookupData
): Promise<{ code: string; status: ReceiptStatus }> {
  const input = parseOrThrow(receiptLookupSchema, data);
  await assertPublished(input.electionId);

  const code = normalizeReceiptCode(input.code);
  if (!isReceiptCode(code)) return { code: input.code.trim(), status: "NOT_FOUND" };

  const ballot = await db.ballot.findUnique({
    where: { receiptCode: code },
    select: { electionId: true, annulled: true },
  });
  const status: ReceiptStatus =
    !ballot || ballot.electionId !== input.electionId
      ? "NOT_FOUND"
      : ballot.annulled
        ? "ANNULLED"
        : "COUNTED";
  return { code: formatReceiptCode(code), status };
}

/** Every receipt code of a published election with its status, sorted by
 *  code. Codes and statuses only. */
export async function listReceipts(
  electionId: string
): Promise<{ code: string; status: Exclude<ReceiptStatus, "NOT_FOUND"> }[]> {
  if (typeof electionId !== "string" || !electionId) throw new Error(errorMSG.electionNotFound);
  await assertPublished(electionId);
  const ballots = await db.ballot.findMany({
    where: { electionId },
    select: { receiptCode: true, annulled: true },
    orderBy: { receiptCode: "asc" },
  });
  return ballots
    .map((ballot) => ({
      code: formatReceiptCode(ballot.receiptCode),
      status: ballot.annulled ? ("ANNULLED" as const) : ("COUNTED" as const),
    }))
    .sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}
