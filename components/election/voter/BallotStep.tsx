"use client";

import type { BallotRace, PublicElection, PublicVoter } from "@/server/elections/voterPage";

/** The ballot, the review and the receipt come next (ELEC-07 steps 4–7). */
export default function BallotStep(_props: {
  election: PublicElection;
  voter: PublicVoter;
  races: BallotRace[];
  onSessionLost: (message: string) => void;
}) {
  return <p className="p-5 text-sm text-muted-foreground">برگه‌ی رأی به‌زودی.</p>;
}
