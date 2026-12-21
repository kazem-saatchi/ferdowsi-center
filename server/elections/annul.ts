// Annulling a vote (ابطال رأی) and restoring it (لغو ابطال), ELEC-14. Only an
// inspector of the election, with their own key file, can do either.
//
// The server cannot tell which ballot is a voter's: the link is sealed to the
// inspectors' keys (voting.ts). The inspector's browser opens their copy of
// voter.sealedBallot and sends the ballot id and the nonce it holds; the
// server checks them against voter.ballotCheck = SHA-256(voterId|ballotId|
// nonce), so a ballot id of another voter, or a made-up one, is refused.
//
// Secrecy: the ballot's choices are read here only to take them off the tally
// (or put them back), exactly as castBallot added them. Nothing returns them,
// and the log rows written here name the voter, so they never carry the
// ballot id, the nonce or a choice. Once annulled, that one ballot is no
// longer secret to anyone who can match the annulled voter with the annulled
// ballot (the known limit the page states); every other ballot stays secret.
//
// Nothing is deleted: the ballot is only flagged, the voter row keeps the
// annulment, and whatever a revote clears from the row moves into the log.

import { timingSafeEqual } from "crypto";
import { db } from "@/lib/db";
import { ElectionInspector, Prisma, VoteChannel } from "@prisma/client";
import {
  AnnulVoteData,
  annulVoteSchema,
  RestoreVoteData,
  restoreVoteSchema,
} from "@/schema/electionSchema";
import { SafePerson } from "@/schema/personSchema";
import { parseOrThrow } from "@/server/validation";
import { BLANK_TALLY_KEY } from "@/lib/election/tally";
import { errorMSG, successMSG } from "@/utils/messages";
import { logAdminEvent } from "./audit";
import { lockElection } from "./locks";
import { encryptToken, hashToken, newToken } from "./tokens";
import { ANNUL_STATUSES } from "./voterRecord";
import { acceptsVotes, ballotCheckOf, CAST_TRANSACTION } from "./voting";

type Actor = Pick<SafePerson, "id" | "firstName" | "lastName">;

//------------------------------------------------------------------------------
// The tally rows of one ballot, as castBallot touched them

/** Every tally row a ballot was added to: each candidate it chose, and the
 *  race's BLANK row for a race where it chose nobody (castBallot's plan makes
 *  every race either blank or 1+ candidates). Sorted by race, then key, like
 *  planBallot, so an annul and a cast never lock tally rows in opposite
 *  orders. */
export function ballotTallies(
  raceIds: readonly string[],
  choices: readonly { candidateId: string; raceId: string }[]
): { raceId: string; key: string }[] {
  const tallies: { raceId: string; key: string }[] = [];
  for (const raceId of raceIds) {
    const chosen = choices.filter((c) => c.raceId === raceId);
    if (chosen.length === 0) tallies.push({ raceId, key: BLANK_TALLY_KEY });
    else for (const c of chosen) tallies.push({ raceId, key: c.candidateId });
  }
  const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return tallies.sort((a, b) => byText(a.raceId, b.raceId) || byText(a.key, b.key));
}

/** Whether `ballotId` and `nonce` are the ones sealed for this voter. */
export function matchesBallotCheck(
  voterId: string,
  ballotId: string,
  nonce: string,
  ballotCheck: string | null
): boolean {
  if (!ballotCheck) return false;
  const given = Buffer.from(ballotCheckOf(voterId, ballotId, nonce), "hex");
  const stored = Buffer.from(ballotCheck, "hex");
  return given.length === stored.length && timingSafeEqual(given, stored);
}

type Tx = Prisma.TransactionClient;

/** The ballot, if it belongs to this election, with the race of each choice. */
async function readBallot(tx: Tx, ballotId: string, electionId: string) {
  const ballot = await tx.ballot.findUnique({
    where: { id: ballotId },
    select: {
      id: true,
      electionId: true,
      annulled: true,
      choices: { select: { candidateId: true, candidate: { select: { raceId: true } } } },
    },
  });
  if (!ballot || ballot.electionId !== electionId) throw new Error(errorMSG.ballotCheckMismatch);
  return ballot;
}

/** Adds `sign` × (weight, 1 ballot) to each tally row the ballot was counted
 *  in: −1 to annul, +1 to restore. */
async function moveTallies(
  tx: Tx,
  electionId: string,
  ballot: Awaited<ReturnType<typeof readBallot>>,
  weight: number,
  sign: 1 | -1
) {
  const races = await tx.electionRace.findMany({ where: { electionId }, select: { id: true } });
  const tallies = ballotTallies(
    races.map((r) => r.id),
    ballot.choices.map((c) => ({ candidateId: c.candidateId, raceId: c.candidate.raceId }))
  );
  for (const tally of tallies) {
    await tx.electionTally.update({
      where: { raceId_key: tally },
      data:
        sign < 0
          ? { weight: { decrement: weight }, ballots: { decrement: 1 } }
          : { weight: { increment: weight }, ballots: { increment: 1 } },
    });
  }
}

async function lockForAnnul(tx: Tx, electionId: string) {
  const election = await lockElection(tx, electionId, "SHARE");
  if (!ANNUL_STATUSES.includes(election.status)) throw new Error(errorMSG.annulNotAllowed);
  return election;
}

async function readVoter(tx: Tx, voterId: string, electionId: string) {
  const voter = await tx.electionVoter.findUnique({ where: { id: voterId } });
  if (!voter || voter.electionId !== electionId) throw new Error(errorMSG.voterNotFound);
  return voter;
}

const iso = (date: Date | null) => date?.toISOString() ?? null;
const json = (value: Prisma.JsonValue | null | undefined) =>
  value === null || value === undefined ? Prisma.DbNull : (value as Prisma.InputJsonValue);

/** What a revote clears from the voter row, kept in the VOTE_ANNULLED log row
 *  (still sealed where it was sealed), and put back by a restore. */
export interface MovedVote {
  votedAt: string | null;
  channel: VoteChannel | null;
  castIp: string | null;
  castUa: string | null;
  castCountry: string | null;
  castCity: string | null;
  castDevice: string | null;
  proxyPersonId: string | null;
  proxyName: string | null;
  proxyDocInfo: string | null;
  evidence: Prisma.JsonValue | null;
  evidenceAt: string | null;
  lastSentAt: string | null;
  firstOpenedAt: string | null;
  tokenVersion: number;
  sealedBallot: Prisma.JsonValue | null;
  ballotCheck: string | null;
}

//------------------------------------------------------------------------------
// Annul

/** Annuls one vote, in one transaction with the election row locked:
 *  1. the election is OPEN (ANNUL_STATUSES: never after closing, when the
 *     totals are visible to admins); a revote only while it still takes
 *     votes;
 *  2. the voter is this election's, has voted and is not annulled (a vote
 *     cast on the new link after an annulment with a revote cleared that
 *     annulment, so it is annulled here like any other);
 *  3. SHA-256(voterId|ballotId|nonce) equals voter.ballotCheck;
 *  4. the voter row takes the annulment (a conditional update: of two
 *     annuls at once, the second changes nothing and is refused);
 *  5. the ballot is flagged annulled, and the voter's weight and 1 ballot
 *     come off every tally row castBallot added it to;
 *  6. with a revote: the vote, the device it came from, a proxy and the
 *     evidence move into the log, the row is cleared, and a new link
 *     replaces the old one (not sent yet, like a reissue);
 *  7. VOTE_ANNULLED with the inspector's name and the reason, never the
 *     ballot id or a choice.
 *  Returns only a message. */
export async function annulVote(
  data: AnnulVoteData,
  inspector: Pick<ElectionInspector, "id" | "electionId">,
  actor: Actor,
  now: Date = new Date()
): Promise<{ message: string }> {
  const input = parseOrThrow(annulVoteSchema, data);
  if (input.electionId !== inspector.electionId) throw new Error(errorMSG.notElectionInspector);
  const token = input.revoteAllowed ? newToken() : null;

  await db.$transaction(async (tx) => {
    const election = await lockForAnnul(tx, inspector.electionId);
    if (input.revoteAllowed && !acceptsVotes(election, now)) {
      throw new Error(errorMSG.revoteOnlyWhileVoting);
    }

    const voter = await readVoter(tx, input.voterId, inspector.electionId);
    if (voter.annulledAt) throw new Error(errorMSG.voteAlreadyAnnulled);
    if (!voter.votedAt || !voter.ballotCheck) throw new Error(errorMSG.voterHasNoVote);
    if (!matchesBallotCheck(voter.id, input.ballotId, input.nonce, voter.ballotCheck)) {
      throw new Error(errorMSG.ballotCheckMismatch);
    }
    const ballot = await readBallot(tx, input.ballotId, voter.electionId);
    if (ballot.annulled) throw new Error(errorMSG.voteAlreadyAnnulled);

    const moved: MovedVote | null = token
      ? {
          votedAt: iso(voter.votedAt),
          channel: voter.channel,
          castIp: voter.castIp,
          castUa: voter.castUa,
          castCountry: voter.castCountry,
          castCity: voter.castCity,
          castDevice: voter.castDevice,
          proxyPersonId: voter.proxyPersonId,
          proxyName: voter.proxyName,
          proxyDocInfo: voter.proxyDocInfo,
          evidence: voter.evidence,
          evidenceAt: iso(voter.evidenceAt),
          lastSentAt: iso(voter.lastSentAt),
          firstOpenedAt: iso(voter.firstOpenedAt),
          tokenVersion: voter.tokenVersion,
          sealedBallot: voter.sealedBallot,
          ballotCheck: voter.ballotCheck,
        }
      : null;

    const { count } = await tx.electionVoter.updateMany({
      where: {
        id: voter.id,
        annulledAt: null,
        votedAt: voter.votedAt,
        ballotCheck: voter.ballotCheck,
        tokenVersion: voter.tokenVersion,
      },
      data: {
        annulledAt: now,
        annulledBy: inspector.id,
        annulReason: input.reason,
        revoteAllowed: input.revoteAllowed,
        ...(token
          ? {
              // sealedBallot and ballotCheck stay until a new vote replaces
              // them: a restore needs them, and they are in the log too.
              votedAt: null,
              channel: null,
              castIp: null,
              castUa: null,
              castCountry: null,
              castCity: null,
              castDevice: null,
              proxyPersonId: null,
              proxyName: null,
              proxyDocInfo: null,
              evidence: Prisma.DbNull,
              evidenceAt: null,
              tokenHash: hashToken(token),
              tokenCipher: encryptToken(token),
              tokenVersion: voter.tokenVersion + 1,
              lastSentAt: null,
              firstOpenedAt: null,
            }
          : {}),
      },
    });
    if (count !== 1) throw new Error(errorMSG.annulChanged);

    const flagged = await tx.ballot.updateMany({
      where: { id: ballot.id, annulled: false },
      data: { annulled: true },
    });
    if (flagged.count !== 1) throw new Error(errorMSG.voteAlreadyAnnulled);
    await moveTallies(tx, voter.electionId, ballot, voter.weight, -1);

    await logAdminEvent(tx, {
      electionId: voter.electionId,
      voterId: voter.id,
      event: "VOTE_ANNULLED",
      actor,
      meta: {
        inspectorId: inspector.id,
        personName: voter.personName,
        reason: input.reason,
        revoteAllowed: input.revoteAllowed,
        weight: voter.weight,
        ...(moved ? { moved, tokenVersion: voter.tokenVersion + 1 } : {}),
      },
    });
  }, CAST_TRANSACTION);

  return { message: token ? successMSG.voteAnnulledRevote : successMSG.voteAnnulled };
}

//------------------------------------------------------------------------------
// Restore

/** The cleared fields of the last VOTE_ANNULLED of this voter. */
async function movedVoteOf(tx: Tx, voterId: string): Promise<MovedVote> {
  const row = await tx.electionAccessLog.findFirst({
    where: { voterId, event: "VOTE_ANNULLED" },
    orderBy: { at: "desc" },
    select: { meta: true },
  });
  const moved = (row?.meta as { moved?: MovedVote } | null)?.moved;
  if (!moved || typeof moved !== "object") throw new Error(errorMSG.annulChanged);
  return moved;
}

const date = (text: string | null | undefined) => (text ? new Date(text) : null);

/** Undoes an annulment, in one transaction with the election row locked:
 *  only while the election is OPEN, the voter has not voted again,
 *  and with the same key check as the annulment. The ballot is counted
 *  again (weight and 1 ballot back on each of its tally rows) and the annul
 *  fields are cleared. After a revote that was not used, the vote and its
 *  evidence come back from the log and the new link is cancelled: a fresh
 *  token nobody has replaces it, ending the new link and its sessions.
 *  Logs VOTE_RESTORED. */
export async function restoreVote(
  data: RestoreVoteData,
  inspector: Pick<ElectionInspector, "id" | "electionId">,
  actor: Actor,
  now: Date = new Date()
): Promise<{ message: string }> {
  const input = parseOrThrow(restoreVoteSchema, data);
  if (input.electionId !== inspector.electionId) throw new Error(errorMSG.notElectionInspector);
  const token = newToken();

  await db.$transaction(async (tx) => {
    await lockForAnnul(tx, inspector.electionId);
    const voter = await readVoter(tx, input.voterId, inspector.electionId);
    if (!voter.annulledAt) throw new Error(errorMSG.voteNotAnnulled);
    // A vote on the new link clears the annulment (castBallot), so the
    // restore above already refuses; this guards a row of the older shape.
    if (voter.revoteAllowed && voter.votedAt) throw new Error(errorMSG.revoteAlreadyUsed);
    if (!matchesBallotCheck(voter.id, input.ballotId, input.nonce, voter.ballotCheck)) {
      throw new Error(errorMSG.ballotCheckMismatch);
    }
    const ballot = await readBallot(tx, input.ballotId, voter.electionId);
    if (!ballot.annulled) throw new Error(errorMSG.voteNotAnnulled);

    const moved = voter.revoteAllowed ? await movedVoteOf(tx, voter.id) : null;

    const { count } = await tx.electionVoter.updateMany({
      // votedAt in the where clause: a vote on the new link that lands
      // meanwhile refuses this restore rather than being overwritten.
      where: {
        id: voter.id,
        annulledAt: voter.annulledAt,
        votedAt: voter.votedAt,
        tokenVersion: voter.tokenVersion,
      },
      data: {
        annulledAt: null,
        annulledBy: null,
        annulReason: null,
        revoteAllowed: false,
        ...(moved
          ? {
              votedAt: date(moved.votedAt),
              channel: moved.channel,
              castIp: moved.castIp,
              castUa: moved.castUa,
              castCountry: moved.castCountry,
              castCity: moved.castCity,
              castDevice: moved.castDevice,
              proxyPersonId: moved.proxyPersonId,
              proxyName: moved.proxyName,
              proxyDocInfo: moved.proxyDocInfo,
              evidence: json(moved.evidence),
              evidenceAt: date(moved.evidenceAt),
              lastSentAt: date(moved.lastSentAt),
              firstOpenedAt: date(moved.firstOpenedAt),
              tokenHash: hashToken(token),
              tokenCipher: encryptToken(token),
              tokenVersion: voter.tokenVersion + 1,
            }
          : {}),
      },
    });
    if (count !== 1) throw new Error(errorMSG.annulChanged);

    const unflagged = await tx.ballot.updateMany({
      where: { id: ballot.id, annulled: true },
      data: { annulled: false },
    });
    if (unflagged.count !== 1) throw new Error(errorMSG.voteNotAnnulled);
    await moveTallies(tx, voter.electionId, ballot, voter.weight, 1);

    await logAdminEvent(tx, {
      electionId: voter.electionId,
      voterId: voter.id,
      event: "VOTE_RESTORED",
      actor,
      meta: {
        inspectorId: inspector.id,
        personName: voter.personName,
        annulReason: voter.annulReason,
        annulledAt: iso(voter.annulledAt),
        linkCancelled: !!moved,
        ...(moved
          ? {
              tokenVersion: voter.tokenVersion + 1,
              // Evidence entered on the cancelled link, if any: kept, sealed.
              ...(voter.evidence ? { sealedPrevious: voter.evidence } : {}),
              previousAt: iso(voter.evidenceAt),
            }
          : {}),
        restoredAt: now.toISOString(),
      },
    });
  }, CAST_TRANSACTION);

  return { message: successMSG.voteRestored };
}
