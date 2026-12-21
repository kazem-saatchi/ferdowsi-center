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

import { db } from "@/lib/db";
import { Election, ElectionVoter } from "@prisma/client";
import { IdentityData, identitySchema } from "@/schema/electionSchema";
import { parseOrThrow } from "@/server/validation";
import { errorMSG, successMSG } from "@/utils/messages";
import { formatBirthDate, OnlineEvidence } from "@/lib/election/evidence";
import { logVoterEvent } from "./audit";
import { RequestDevice } from "./device";
import { sealForInspectors } from "./seal";
import { hashToken } from "./tokens";
import { readVoterCookie, signVoterCookie } from "./voterCookie";

export type CookieVoter = ElectionVoter & {
  election: Election;
  /** When this voting session (cookie) began; see readVoterCookie. */
  sessionStartedAt: Date;
};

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
  return { ok: true, voter: { ...voter, sessionStartedAt: session.startedAt } };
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
 *  time. Nothing is compared and there are no attempts to count: it is
 *  evidence for an inspector, not a check. A resubmit replaces it, and the
 *  log keeps the earlier one, still sealed, in `sealedPrevious`. Neither the
 *  national ID nor the birth date is stored, logged or returned in the
 *  clear. */
export async function submitIdentity(
  data: IdentityData,
  voter: Pick<ElectionVoter, "id" | "electionId" | "tokenVersion" | "votedAt">,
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
  const sealed = sealForInspectors(await sealingKeys(voter.electionId), evidence);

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
