// Voting by link (no login). For now only the check `voterAction` runs before
// every voter action; the identity step and the cast come with the public
// voting page (ELEC-07).

import { db } from "@/lib/db";
import { Election, ElectionVoter } from "@prisma/client";
import { errorMSG } from "@/utils/messages";
import { verifyVoterCookie } from "./voterCookie";

export type CookieVoter = ElectionVoter & { election: Election };

export type CookieVoterResult =
  | { ok: true; voter: CookieVoter }
  | { ok: false; message: string };

/** Whether `election` takes votes at `now`. `OPEN` past `closesAt` counts as
 *  closed even before an admin closes it (ELEC-09). */
export function acceptsVotes(election: Election, now: Date): boolean {
  return (
    election.status === "OPEN" &&
    election.opensAt.getTime() <= now.getTime() &&
    now.getTime() < election.closesAt.getTime()
  );
}

/** The voter behind a voting cookie, if the cookie is genuine and unexpired,
 *  the link it came from has not been replaced since, and the election is
 *  taking votes. */
export async function findCookieVoter(
  cookieValue: string | undefined,
  now: Date = new Date()
): Promise<CookieVoterResult> {
  const cookie = verifyVoterCookie(cookieValue, now);
  if (!cookie) {
    // Usually the 30 minutes ran out; a forged cookie gets the same answer.
    return { ok: false, message: errorMSG.votingSessionExpired };
  }

  const voter = await db.electionVoter.findUnique({
    where: { id: cookie.voterId },
    include: { election: true },
  });
  // A reissued link bumps tokenVersion, ending cookies the old link opened.
  if (!voter || voter.tokenVersion !== cookie.tokenVersion) {
    return { ok: false, message: errorMSG.votingLinkInvalid };
  }
  if (!acceptsVotes(voter.election, now)) {
    return { ok: false, message: errorMSG.electionNotAcceptingVotes };
  }
  return { ok: true, voter };
}
