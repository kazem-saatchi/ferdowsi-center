// Row locks on the election, for writes that depend on its status.
//
// Reading the status and then writing is not enough: between the two, another
// request can open the election (or close it), and the write lands on an
// election in the wrong state. Locking the election row inside the writing
// transaction closes that gap, because the status changes themselves
// (openElection, cancel, and later close) are UPDATEs of the same row:
//
// - DRAFT-only writes take `FOR UPDATE`. An opening that starts meanwhile
//   waits for them, and then sees what they wrote; a write that starts while
//   an opening runs waits for it, and then sees OPEN and is refused.
// - Casting a ballot takes `FOR SHARE`: many ballots can be cast at once, but
//   a status change waits until the ballots in flight are in, and a ballot
//   that comes after it sees the new status.
//
// Postgres re-reads the locked row once the lock is granted, so the status
// returned is the committed one, not the one at the start of the statement.

import { db } from "@/lib/db";
import { ElectionStatus, Prisma } from "@prisma/client";
import { errorMSG } from "@/utils/messages";

export interface LockedElection {
  id: string;
  status: ElectionStatus;
  opensAt: Date;
  closesAt: Date;
}

type LockMode = "UPDATE" | "SHARE";

/** Locks the election row for the rest of `tx` and returns its current
 *  status and voting window. Throws when there is no such election. */
export async function lockElection(
  tx: Prisma.TransactionClient,
  electionId: string,
  mode: LockMode
): Promise<LockedElection> {
  // Two literal queries rather than an interpolated keyword: $queryRaw only
  // binds values, never SQL.
  const rows =
    mode === "UPDATE"
      ? await tx.$queryRaw<LockedElection[]>`
          SELECT "id", "status"::text AS "status", "opensAt", "closesAt"
          FROM "Election" WHERE "id" = ${electionId} FOR UPDATE`
      : await tx.$queryRaw<LockedElection[]>`
          SELECT "id", "status"::text AS "status", "opensAt", "closesAt"
          FROM "Election" WHERE "id" = ${electionId} FOR SHARE`;
  if (!rows || rows.length === 0) throw new Error(errorMSG.electionNotFound);
  return rows[0];
}

/** Locks the election and refuses unless it is still a DRAFT. */
export async function lockDraftElection(
  tx: Prisma.TransactionClient,
  electionId: string
): Promise<LockedElection> {
  const election = await lockElection(tx, electionId, "UPDATE");
  if (election.status !== "DRAFT") throw new Error(errorMSG.electionNotDraft);
  return election;
}

/** Runs `write` in a transaction that first locks the election and checks it
 *  is a DRAFT: the one way to change anything that is frozen at opening
 *  (races, candidates, inspectors and their keys, the draft settings). */
export function withDraftElection<T>(
  electionId: string,
  write: (tx: Prisma.TransactionClient) => Promise<T>
): Promise<T> {
  return db.$transaction(async (tx) => {
    await lockDraftElection(tx, electionId);
    return write(tx);
  });
}
