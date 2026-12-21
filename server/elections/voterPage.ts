// What the voting page (/v) shows, read on the server from the voting cookie
// alone (ELEC-07, step 2). Read-only, and separate from voterAction on
// purpose: voterAction refuses unless the election is taking votes, while
// this page must also say "not open yet", "closed", "cancelled", "already
// voted" and "annulled".
//
// Everything returned goes to the voter's browser, so it is plain data
// (strings, numbers) and holds only what that voter may see: never another
// voter, a token, the evidence, or anything about a ballot.

import { db } from "@/lib/db";
import { VoteChannel, VoteWeighting } from "@prisma/client";
import type { CandidateCardData } from "@/components/election/CandidateCard";
import { acceptsVotes, identifiedInSession, loadCookieVoter } from "./voting";
import { listCandidates } from "./queries";

export interface PublicElection {
  title: string;
  description: string | null;
  /** ISO times. */
  opensAt: string;
  closesAt: string;
}

export interface PublicVoter {
  personName: string;
  plaques: number[];
  unitCount: number;
  weight: number;
  weighting: VoteWeighting;
}

export interface BallotRace {
  id: string;
  title: string;
  seats: number;
  maxChoices: number;
  candidates: CandidateCardData[];
}

export type VoterPageState =
  /** No cookie, or an expired one: open the link again. */
  | { kind: "expired" }
  /** An unknown or replaced link, or a cookie from one. Nothing else is
   *  shown: not even which election. */
  | { kind: "invalid" }
  | { kind: "cancelled"; election: PublicElection; reason: string | null }
  | {
      kind: "annulled";
      election: PublicElection;
      annulledAt: string | null;
      reason: string | null;
      inspectorName: string | null;
    }
  | {
      kind: "voted";
      election: PublicElection;
      votedAt: string;
      channel: VoteChannel | null;
      /** Online only: as recorded at the vote. */
      device: string | null;
      city: string | null;
    }
  /** Open, but before opensAt: a countdown and the candidates, read-only.
   *  No name: nobody has said who they are yet. */
  | { kind: "notOpen"; election: PublicElection; races: BallotRace[] }
  | { kind: "closed"; election: PublicElection }
  /** The identity step, again in every voting session. */
  | { kind: "identity"; election: PublicElection; voter: PublicVoter }
  | { kind: "ballot"; election: PublicElection; voter: PublicVoter; races: BallotRace[] };

/** Every race with its candidates in ballot order, as cards: no ids of
 *  people, no mandate details. Withdrawn candidates stay, greyed out. */
export async function ballotRaces(electionId: string): Promise<BallotRace[]> {
  const races = await listCandidates(electionId);
  return races.map((race) => ({
    id: race.id,
    title: race.title,
    seats: race.seats,
    maxChoices: race.maxChoices,
    candidates: race.candidates.map((c) => ({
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

function reasonFrom(meta: unknown): string | null {
  const reason = (meta as { reason?: unknown } | null)?.reason;
  return typeof reason === "string" && reason ? reason : null;
}

export async function getVoterPage(
  cookieValue: string | undefined,
  options: { invalidLink?: boolean } = {},
  now: Date = new Date()
): Promise<VoterPageState> {
  if (options.invalidLink) return { kind: "invalid" };
  const found = await loadCookieVoter(cookieValue, now);
  if (!found.ok) return { kind: found.reason === "NO_SESSION" ? "expired" : "invalid" };

  const voter = found.voter;
  const e = voter.election;
  const election: PublicElection = {
    title: e.title,
    description: e.description,
    opensAt: e.opensAt.toISOString(),
    closesAt: e.closesAt.toISOString(),
  };

  // A voter row exists only once the election has opened.
  if (e.status === "DRAFT") return { kind: "invalid" };

  if (e.status === "CANCELLED") {
    const cancelled = await db.electionAccessLog.findFirst({
      where: { electionId: e.id, event: "ELECTION_CANCELLED" },
      orderBy: { at: "desc" },
      select: { meta: true },
    });
    return { kind: "cancelled", election, reason: reasonFrom(cancelled?.meta) };
  }

  // Annulled with a revote allowed: the old link is already dead (a new
  // token was issued), so a voter that gets here may vote again.
  if (voter.annulledAt && !voter.revoteAllowed) {
    const inspector = voter.annulledBy
      ? await db.electionInspector.findUnique({
          where: { id: voter.annulledBy },
          select: { personName: true },
        })
      : null;
    return {
      kind: "annulled",
      election,
      annulledAt: voter.annulledAt.toISOString(),
      reason: voter.annulReason,
      inspectorName: inspector?.personName ?? null,
    };
  }

  if (voter.votedAt) {
    const online = voter.channel === "ONLINE";
    return {
      kind: "voted",
      election,
      votedAt: voter.votedAt.toISOString(),
      channel: voter.channel,
      device: online ? voter.castDevice : null,
      city: online ? voter.castCity : null,
    };
  }

  if (e.status === "OPEN" && now.getTime() < e.opensAt.getTime()) {
    return { kind: "notOpen", election, races: await ballotRaces(e.id) };
  }
  if (!acceptsVotes(e, now)) return { kind: "closed", election };

  const publicVoter: PublicVoter = {
    personName: voter.personName,
    plaques: voter.plaques,
    unitCount: voter.unitCount,
    weight: voter.weight,
    weighting: e.weighting,
  };
  // The identity step counts only in the session that filled it in: a
  // session opened earlier from a copy of the link, or any other session,
  // gets the identity step, not the ballot.
  if (!identifiedInSession(voter, voter)) return { kind: "identity", election, voter: publicVoter };
  return { kind: "ballot", election, voter: publicVoter, races: await ballotRaces(e.id) };
}
