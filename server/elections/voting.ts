// Voting (ELEC-07, ELEC-08): opening a link, the identity step and casting a
// ballot. One cast transaction serves every channel: the owner's link
// (ONLINE) and the office (IN_PERSON, PROXY, in officeVotes.ts).
//
// Ballot secrecy, which everything here is written around:
// - the Ballot row has no voter id, no weight and no time; its id is random;
// - the voter row gets only the fact of voting, and the link to the ballot
//   sealed to the inspectors' keys (sealedBallot) with a check hash that a
//   nonce inside the seal makes unguessable (ballotCheck);
// - the log row of the cast names the voter, so it never carries the ballot
//   id, the receipt code or anything chosen;
// - the receipt code goes back to the voter's own screen and nowhere else.

import { createHash, randomBytes, randomInt, randomUUID } from "crypto";
import { db } from "@/lib/db";
import { Election, ElectionVoter, Prisma, VoteChannel } from "@prisma/client";
import {
  BallotChoicesData,
  ballotChoicesSchema,
  CastBallotData,
  castBallotSchema,
  IdentityData,
  identitySchema,
} from "@/schema/electionSchema";
import { SafePerson } from "@/schema/personSchema";
import { parseOrThrow } from "@/server/validation";
import { errorMSG, successMSG } from "@/utils/messages";
import { formatBirthDate, IdentityEvidence, OnlineEvidence } from "@/lib/election/evidence";
import { RECEIPT_ALPHABET, RECEIPT_LENGTH } from "@/lib/election/receipt";
import { EARLIER_ANNULMENT_KEY, EarlierAnnulmentMeta } from "@/lib/election/linkStatus";
import { logVoterEvent } from "./audit";
import { BrowserInfo, describeDevice, RequestDevice } from "./device";
import { BLANK_TALLY_KEY } from "./elections";
import { lockElection } from "./locks";
import { sealForInspectors } from "./seal";
import { hashToken } from "./tokens";
import { readVoterCookie, signVoterCookie } from "./voterCookie";

type Actor = Pick<SafePerson, "id" | "firstName" | "lastName">;

export type CookieVoter = ElectionVoter & {
  election: Election;
  /** When this voting session (cookie) began; see readVoterCookie. */
  sessionStartedAt: Date;
  /** The random id of this voting session (cookie). */
  sessionId: string;
};

/** The key in ElectionVoter.evidence, next to the inspectors' sealed boxes
 *  (keyed by inspector id, a uuid, so never this), that holds the id of the
 *  voting session that entered the evidence. Not sealed: it is random and
 *  says nothing about the voter or the evidence. Only that session may vote
 *  on it; another session (someone with a copy of the link) has to fill in
 *  the identity step itself. Office evidence has none. */
export const EVIDENCE_SESSION_KEY = "session";

/** The voting session the evidence on a voter row was entered in, if any. */
export function evidenceSessionOf(evidence: Prisma.JsonValue | null | undefined): string | null {
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) return null;
  const session = (evidence as Record<string, unknown>)[EVIDENCE_SESSION_KEY];
  return typeof session === "string" ? session : null;
}

/** Whether this voting session filled in the identity step: the evidence on
 *  the row was entered since the session began, and by this session. */
export function identifiedInSession(
  voter: Pick<ElectionVoter, "evidence" | "evidenceAt">,
  session: { sessionId: string; sessionStartedAt: Date }
): boolean {
  return (
    voter.evidenceAt !== null &&
    voter.evidenceAt.getTime() >= session.sessionStartedAt.getTime() &&
    evidenceSessionOf(voter.evidence) === session.sessionId
  );
}

export type CookieVoterResult =
  | { ok: true; voter: CookieVoter }
  | { ok: false; message: string };

/** Whether `election` takes votes at `now`. `OPEN` past `closesAt` counts as
 *  closed even before an admin closes it (ELEC-09). */
export function acceptsVotes(
  election: Pick<Election, "status" | "opensAt" | "closesAt">,
  now: Date
): boolean {
  return (
    election.status === "OPEN" &&
    election.opensAt.getTime() <= now.getTime() &&
    now.getTime() < election.closesAt.getTime()
  );
}

/** The voter behind a voting cookie, whatever the state of the election:
 *  the /v page reads this to show a closed or cancelled election too.
 *  `NO_SESSION`: no cookie, or a forged or expired one. `INVALID`: the
 *  voter is gone or the link was replaced since the cookie was set. */
export async function loadCookieVoter(
  cookieValue: string | undefined,
  now: Date = new Date()
): Promise<{ ok: true; voter: CookieVoter } | { ok: false; reason: "NO_SESSION" | "INVALID" }> {
  const session = readVoterCookie(cookieValue, now);
  if (!session) return { ok: false, reason: "NO_SESSION" };

  const voter = await db.electionVoter.findUnique({
    where: { id: session.voterId },
    include: { election: true },
  });
  // A reissued link bumps tokenVersion, ending cookies the old link opened.
  if (!voter || voter.tokenVersion !== session.tokenVersion) {
    return { ok: false, reason: "INVALID" };
  }
  return {
    ok: true,
    voter: { ...voter, sessionStartedAt: session.startedAt, sessionId: session.sessionId },
  };
}

/** The voter behind a voting cookie, if the cookie is genuine and unexpired,
 *  the link it came from has not been replaced since, and the election is
 *  taking votes. What voterAction checks before every voter action. */
export async function findCookieVoter(
  cookieValue: string | undefined,
  now: Date = new Date()
): Promise<CookieVoterResult> {
  const found = await loadCookieVoter(cookieValue, now);
  if (!found.ok) {
    // NO_SESSION: usually the 30 minutes ran out; a forged cookie gets the
    // same answer.
    return {
      ok: false,
      message:
        found.reason === "NO_SESSION" ? errorMSG.votingSessionExpired : errorMSG.votingLinkInvalid,
    };
  }
  if (!acceptsVotes(found.voter.election, now)) {
    return { ok: false, message: errorMSG.electionNotAcceptingVotes };
  }
  return found;
}

//------------------------------------------------------------------------------
// Opening a link: /v/<token>

/** What newToken makes: 22 base64url characters. Anything else is refused
 *  without a database lookup. */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{22}$/;

export type OpenLinkResult = { ok: true; cookie: string } | { ok: false };

/** Finds the voter of a link by the token's hash, marks the link opened and
 *  logs LINK_OPENED, and returns the value of the voting cookie. A link that
 *  was replaced (reissued) no longer has its hash on any row, so it is
 *  refused like an unknown one. The cookie is made whatever the election's
 *  state, so the page can say it is closed, cancelled or already voted.
 *  The token itself goes nowhere: not into the log, not into an error. */
export async function openVotingLink(
  token: string,
  device: RequestDevice,
  now: Date = new Date()
): Promise<OpenLinkResult> {
  if (typeof token !== "string" || !TOKEN_SHAPE.test(token)) return { ok: false };

  const voter = await db.electionVoter.findUnique({
    where: { tokenHash: hashToken(token) },
    select: { id: true, electionId: true, tokenVersion: true },
  });
  if (!voter) return { ok: false };

  await db.$transaction([
    db.electionVoter.updateMany({
      where: { id: voter.id, firstOpenedAt: null },
      data: { firstOpenedAt: now },
    }),
    logVoterEvent(db, {
      electionId: voter.electionId,
      voterId: voter.id,
      event: "LINK_OPENED",
      device,
      meta: { tokenVersion: voter.tokenVersion },
    }),
  ]);

  return {
    ok: true,
    cookie: signVoterCookie({ voterId: voter.id, tokenVersion: voter.tokenVersion }, now),
  };
}

//------------------------------------------------------------------------------
// The identity step

function sealingKeys(electionId: string) {
  // Keys can change only while DRAFT (setInspectorKey), so after opening
  // they are fixed and may be read outside the transaction.
  return db.electionInspector.findMany({
    where: { electionId },
    select: { id: true, publicKey: true },
  });
}

/** Seals what the voter entered to every inspector and stores it with the
 *  time and the id of this voting session (EVIDENCE_SESSION_KEY), so only
 *  this session can vote on it. Nothing is compared and there are no
 *  attempts to count: it is evidence for an inspector, not a check. A
 *  resubmit, from this session or another, replaces it, and the log keeps
 *  the earlier one, still sealed, in `sealedPrevious`. Neither the national
 *  ID nor the birth date is stored, logged or returned in the clear. */
export async function submitIdentity(
  data: IdentityData,
  voter: Pick<CookieVoter, "id" | "electionId" | "tokenVersion" | "votedAt" | "sessionId">,
  device: RequestDevice,
  now: Date = new Date()
): Promise<{ message: string }> {
  const input = parseOrThrow(identitySchema, data);
  if (voter.votedAt) throw new Error(errorMSG.alreadyVoted);

  const evidence: OnlineEvidence = {
    kind: "ONLINE",
    nationalId: input.nationalId,
    birthDate: formatBirthDate(input.birthDate),
    declaredAt: now.toISOString(),
  };
  const sealed = {
    ...sealForInspectors(await sealingKeys(voter.electionId), evidence),
    [EVIDENCE_SESSION_KEY]: voter.sessionId,
  };

  await db.$transaction(async (tx) => {
    const previous = await tx.electionVoter.findUnique({
      where: { id: voter.id },
      select: { evidence: true, evidenceAt: true },
    });
    const { count } = await tx.electionVoter.updateMany({
      where: { id: voter.id, votedAt: null, tokenVersion: voter.tokenVersion },
      data: { evidence: sealed, evidenceAt: now },
    });
    if (count !== 1) throw new Error(errorMSG.alreadyVoted);
    await logVoterEvent(tx, {
      electionId: voter.electionId,
      voterId: voter.id,
      event: "IDENTITY_SUBMITTED",
      device,
      browser: input.browser,
      meta: previous?.evidence
        ? {
            resubmitted: true,
            sealedPrevious: previous.evidence,
            previousAt: previous.evidenceAt?.toISOString() ?? null,
          }
        : { resubmitted: false },
    });
  });
  return { message: successMSG.identitySubmitted };
}

//------------------------------------------------------------------------------
// The ballot

export interface BallotRaceRule {
  id: string;
  title: string;
  maxChoices: number;
  candidates: { id: string; withdrawn: boolean }[];
}

export interface BallotPlan {
  /** BallotChoice rows, without the ballot id. */
  candidateIds: string[];
  /** Every tally row to add this ballot to, in a fixed order (race, then
   *  key), so two ballots never lock tally rows in opposite orders and
   *  deadlock. */
  tallies: { raceId: string; key: string }[];
  /** Blank in every race. */
  blank: boolean;
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Checks a ballot against the races of its election: every race answered
 *  exactly once, either blank or with 1 to maxChoices distinct candidates of
 *  that race who have not withdrawn. */
export function planBallot(races: BallotRaceRule[], ballot: BallotChoicesData): BallotPlan {
  const input = parseOrThrow(ballotChoicesSchema, ballot);
  const answers = new Map<string, (typeof input.races)[number]>();
  for (const answer of input.races) {
    if (answers.has(answer.raceId)) throw new Error(errorMSG.ballotIncomplete);
    answers.set(answer.raceId, answer);
  }
  if (answers.size !== races.length || races.some((race) => !answers.has(race.id))) {
    throw new Error(errorMSG.ballotIncomplete);
  }

  const candidateIds: string[] = [];
  const tallies: { raceId: string; key: string }[] = [];
  for (const race of races) {
    const answer = answers.get(race.id)!;
    if (answer.blank) {
      if (answer.candidateIds.length) throw new Error(errorMSG.ballotBlankWithChoices);
      tallies.push({ raceId: race.id, key: BLANK_TALLY_KEY });
      continue;
    }
    if (answer.candidateIds.length === 0) throw new Error(errorMSG.ballotIncomplete);
    if (new Set(answer.candidateIds).size !== answer.candidateIds.length) {
      throw new Error(errorMSG.ballotDuplicateChoice);
    }
    if (answer.candidateIds.length > race.maxChoices) {
      throw new Error(errorMSG.ballotTooManyChoices);
    }
    const inRace = new Map(race.candidates.map((c) => [c.id, c]));
    for (const candidateId of answer.candidateIds) {
      const candidate = inRace.get(candidateId);
      if (!candidate) throw new Error(errorMSG.ballotInvalidCandidate);
      if (candidate.withdrawn) throw new Error(errorMSG.ballotWithdrawnCandidate);
      candidateIds.push(candidateId);
      tallies.push({ raceId: race.id, key: candidateId });
    }
  }

  tallies.sort((a, b) => byText(a.raceId, b.raceId) || byText(a.key, b.key));
  return { candidateIds, tallies, blank: candidateIds.length === 0 };
}

/** 8 characters from the unambiguous alphabet, uniformly at random. */
export function newReceiptCode(): string {
  let code = "";
  for (let i = 0; i < RECEIPT_LENGTH; i++) {
    code += RECEIPT_ALPHABET[randomInt(RECEIPT_ALPHABET.length)];
  }
  return code;
}

/** SHA-256(voterId|ballotId|nonce), hex: what ElectionVoter.ballotCheck
 *  holds. An inspector who opens sealedBallot gets the ballot id and the
 *  nonce, and the annul action proves with this that they belong to this
 *  voter (ELEC-14). Without the nonce, which exists only inside the seal,
 *  nobody can find the pair by hashing every voter with every ballot. */
export function ballotCheckOf(voterId: string, ballotId: string, nonce: string): string {
  return createHash("sha256").update(`${voterId}|${ballotId}|${nonce}`, "utf8").digest("hex");
}

/** How long a cast may take: Prisma's default of 5 s is tight from Vercel to
 *  Supabase when ballots queue on the same tally rows. */
export const CAST_TRANSACTION = { maxWait: 10_000, timeout: 20_000 } as const;

const RECEIPT_ATTEMPTS = 3;

/** Whether a failed write was a clash on Ballot.receiptCode. The whole
 *  transaction has rolled back, so it can run again with another code. (A
 *  failed statement aborts a Postgres transaction, so the retry cannot
 *  happen inside it.) */
function isReceiptClash(error: unknown): boolean {
  const e = error as { code?: unknown; meta?: { target?: unknown } } | null;
  return e?.code === "P2002" && JSON.stringify(e.meta?.target ?? "").includes("receiptCode");
}

export interface CastInput {
  voter: Pick<ElectionVoter, "id" | "electionId" | "weight">;
  channel: VoteChannel;
  ballot: BallotChoicesData;
  /** The request that cast it: the voter's phone online, the office
   *  computer for IN_PERSON and PROXY. */
  device: RequestDevice | null;
  browser?: BrowserInfo;
  /** ONLINE: the link's token version, and this voting session: when it
   *  began and its id. The identity step must have been sent since, by this
   *  same session. */
  online?: { tokenVersion: number; sessionStartedAt: Date; sessionId: string };
  /** IN_PERSON and PROXY: the staff member, and what they checked, sealed
   *  now as the evidence; for PROXY, the representative and the power of
   *  attorney. */
  office?: {
    actor: Actor;
    evidence: IdentityEvidence;
    proxy?: {
      personId: string;
      name: string;
      docInfo: string;
      /** A representative not yet on file, created with the vote. */
      newPerson?: Prisma.PersonCreateInput;
    };
  };
}

/** Casts one ballot, for any channel, in one transaction:
 *  1. the election row is locked FOR SHARE and must be taking votes, so a
 *     close or cancel waits for the ballots in flight and none comes after;
 *  2. the ballot is checked against the races as they are now: a candidate
 *     who withdrew a moment ago cannot be chosen;
 *  3. the voter row is marked voted by a conditional update that must change
 *     exactly one row: not voted yet, not annulled without a revote, its
 *     annulment (if any) the one read in this transaction, and,
 *     online, the same link with identity evidence entered by this session
 *     (its session id stored with the evidence) since it began. Of two
 *     submits at once, the second waits on the first's row lock, then sees
 *     votedAt set, changes nothing and is refused;
 *  4. the same update stores sealedBallot and ballotCheck. A vote on the new
 *     link after an annulment with a revote also clears the annulment from
 *     the row: the voter is then like any other voter, and this vote can be
 *     annulled and restored like any other. The earlier annulment goes into
 *     this BALLOT_CAST row (EARLIER_ANNULMENT_KEY), where the minutes and the
 *     participation file read it; its ballot stays annulled, and since the
 *     row no longer holds its ballot link it can never be restored;
 *  5. the Ballot (no voter, no weight, no time; a random id and receipt
 *     code) and its BallotChoice rows;
 *  6. the voter's weight and 1 ballot added to each chosen candidate's
 *     tally row, or the race's BLANK row: rows made at opening, updated with
 *     an atomic increment, never created here;
 *  7. BALLOT_CAST in the log, without the ballot id or anything chosen.
 *  Returns only the receipt code, for the voter's own screen. */
export async function castBallot(
  input: CastInput,
  now: Date = new Date()
): Promise<{ receiptCode: string }> {
  const { voter, channel, online, office } = input;
  if (
    (channel === "ONLINE") !== !!online ||
    (channel !== "ONLINE") !== !!office ||
    (channel === "PROXY") !== !!office?.proxy
  ) {
    throw new Error(errorMSG.ballotNotSaved);
  }

  const inspectors = await sealingKeys(voter.electionId);
  const ballotId = randomUUID();
  const nonce = randomBytes(16).toString("base64url");
  const sealedBallot = sealForInspectors(inspectors, { ballotId, nonce });
  const ballotCheck = ballotCheckOf(voter.id, ballotId, nonce);
  const evidence = office ? sealForInspectors(inspectors, office.evidence) : null;

  for (let attempt = 1; ; attempt++) {
    const receiptCode = newReceiptCode();
    try {
      await db.$transaction(async (tx) => {
        const election = await lockElection(tx, voter.electionId, "SHARE");
        if (!acceptsVotes(election, now)) throw new Error(errorMSG.electionNotAcceptingVotes);

        const races = await tx.electionRace.findMany({
          where: { electionId: voter.electionId },
          select: {
            id: true,
            title: true,
            maxChoices: true,
            candidates: { select: { id: true, withdrawn: true } },
          },
        });
        const plan = planBallot(races, input.ballot);

        const current = await tx.electionVoter.findUnique({
          where: { id: voter.id },
          select: {
            evidence: true,
            annulledAt: true,
            annulledBy: true,
            annulReason: true,
            revoteAllowed: true,
          },
        });
        const previousEvidence = office ? current?.evidence ?? null : null;
        const earlierAnnulment: EarlierAnnulmentMeta | null =
          current?.annulledAt && current.revoteAllowed
            ? {
                annulledAt: current.annulledAt.toISOString(),
                annulledBy: current.annulledBy,
                annulReason: current.annulReason,
              }
            : null;
        if (office?.proxy?.newPerson) await tx.person.create({ data: office.proxy.newPerson });

        const { count } = await tx.electionVoter.updateMany({
          where: {
            id: voter.id,
            electionId: voter.electionId,
            votedAt: null,
            // The annulment read above, so the one moved into the log is the
            // one cleared here; a restore or annul meanwhile refuses this.
            annulledAt: current?.annulledAt ?? null,
            OR: [{ annulledAt: null }, { revoteAllowed: true }],
            ...(online
              ? {
                  tokenVersion: online.tokenVersion,
                  evidenceAt: { gte: online.sessionStartedAt },
                  evidence: { path: [EVIDENCE_SESSION_KEY], equals: online.sessionId },
                }
              : {}),
          },
          data: {
            votedAt: now,
            channel,
            sealedBallot,
            ballotCheck,
            ...(earlierAnnulment
              ? { annulledAt: null, annulledBy: null, annulReason: null, revoteAllowed: false }
              : {}),
            ...(online
              ? {
                  castIp: input.device?.ip ?? null,
                  castUa: input.device?.userAgent ?? null,
                  castCountry: input.device?.country ?? null,
                  castCity: input.device?.city ?? null,
                  castDevice: input.device ? describeDevice(input.device) : null,
                }
              : {
                  // At the office the device is the office's own: it says
                  // nothing about the voter, and goes in the log row.
                  castIp: null,
                  castUa: null,
                  castCountry: null,
                  castCity: null,
                  castDevice: null,
                  evidence: evidence!,
                  evidenceAt: now,
                }),
            ...(office?.proxy
              ? {
                  proxyPersonId: office.proxy.personId,
                  proxyName: office.proxy.name,
                  proxyDocInfo: office.proxy.docInfo,
                }
              : {}),
          },
        });
        if (count !== 1) throw new Error(await refusal(tx, voter.id, online?.tokenVersion));

        await tx.ballot.create({
          data: { id: ballotId, electionId: voter.electionId, receiptCode, blank: plan.blank },
          select: { id: true },
        });
        if (plan.candidateIds.length) {
          await tx.ballotChoice.createMany({
            data: plan.candidateIds.map((candidateId) => ({ ballotId, candidateId })),
          });
        }
        for (const tally of plan.tallies) {
          await tx.electionTally.update({
            where: { raceId_key: tally },
            data: { weight: { increment: voter.weight }, ballots: { increment: 1 } },
          });
        }

        await logVoterEvent(tx, {
          electionId: voter.electionId,
          voterId: voter.id,
          event: "BALLOT_CAST",
          device: input.device,
          browser: input.browser,
          actor: office?.actor,
          meta: {
            channel,
            ...(office?.proxy
              ? { proxyPersonId: office.proxy.personId, proxyName: office.proxy.name }
              : {}),
            ...(previousEvidence ? { sealedPrevious: previousEvidence } : {}),
            ...(earlierAnnulment ? { [EARLIER_ANNULMENT_KEY]: earlierAnnulment } : {}),
          },
        });
      }, CAST_TRANSACTION);
      return { receiptCode };
    } catch (error) {
      if (attempt < RECEIPT_ATTEMPTS && isReceiptClash(error)) continue;
      throw error;
    }
  }
}

/** Why the conditional update matched no row, for the message. */
async function refusal(
  tx: Prisma.TransactionClient,
  voterId: string,
  tokenVersion: number | undefined
): Promise<string> {
  const row = await tx.electionVoter.findUnique({
    where: { id: voterId },
    select: { votedAt: true, annulledAt: true, revoteAllowed: true, tokenVersion: true },
  });
  if (!row) return errorMSG.voterNotFound;
  if (tokenVersion !== undefined && row.tokenVersion !== tokenVersion) {
    return errorMSG.votingLinkInvalid;
  }
  if (row.annulledAt && !row.revoteAllowed) return errorMSG.voteAnnulled;
  if (row.votedAt) return errorMSG.alreadyVoted;
  return tokenVersion !== undefined ? errorMSG.identityRequired : errorMSG.alreadyVoted;
}

/** The owner's own ballot, through their link. Always ONLINE: nothing the
 *  browser sends can make it a proxy or an office vote. */
export async function castOnlineBallot(
  data: CastBallotData,
  voter: CookieVoter,
  device: RequestDevice,
  now: Date = new Date()
): Promise<{ receiptCode: string; message: string }> {
  const input = parseOrThrow(castBallotSchema, data);
  const { receiptCode } = await castBallot(
    {
      voter,
      channel: "ONLINE",
      ballot: { races: input.races },
      device,
      browser: input.browser,
      online: {
        tokenVersion: voter.tokenVersion,
        sessionStartedAt: voter.sessionStartedAt,
        sessionId: voter.sessionId,
      },
    },
    now
  );
  return { receiptCode, message: successMSG.ballotCast };
}
