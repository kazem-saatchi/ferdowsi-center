// Writes to ElectionAccessLog, the append-only election log. The report and
// the voter record (ELEC-12, ELEC-14) read it back. Rows are never updated or
// deleted.

import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { SafePerson } from "@/schema/personSchema";

/** Events the admin pages write. The voting and inspector events
 *  (LINK_OPENED, BALLOT_CAST, VOTE_ANNULLED, …) come with their tickets. */
export type AdminLogEvent =
  | "ELECTION_CREATED"
  | "ELECTION_UPDATED"
  | "DESCRIPTION_CHANGED"
  | "CLOSE_EXTENDED"
  | "ELECTION_CANCELLED"
  | "RACE_ADDED"
  | "RACE_UPDATED"
  | "RACE_DELETED"
  | "INSPECTOR_ADDED"
  | "INSPECTOR_REMOVED"
  | "CANDIDATE_ADDED"
  | "CANDIDATE_UPDATED"
  | "CANDIDATE_DELETED"
  | "CANDIDATE_WITHDRAWN"
  | "ELECTION_OPENED"
  | "LINK_COPIED"
  | "LINK_WHATSAPP"
  | "LINK_REISSUED"
  | "LINKS_EXPORTED"
  // By an inspector on their own page, not an admin; same shape of row.
  | "INSPECTOR_KEY_SET";

type Client = Prisma.TransactionClient | typeof db;

export function actorName(actor: Pick<SafePerson, "firstName" | "lastName">): string {
  return `${actor.firstName} ${actor.lastName}`.trim();
}

/** One log row by an admin (or an inspector, for INSPECTOR_KEY_SET). The
 *  actor's name goes into `meta` too, like the other denormalized names, so
 *  the log reads without a join. `voterId` when the event is about one voter. */
export function logAdminEvent(
  client: Client,
  entry: {
    electionId: string;
    event: AdminLogEvent;
    voterId?: string;
    actor: Pick<SafePerson, "id" | "firstName" | "lastName">;
    meta?: Record<string, unknown>;
  }
) {
  return client.electionAccessLog.create({
    data: {
      electionId: entry.electionId,
      voterId: entry.voterId,
      event: entry.event,
      actorId: entry.actor.id,
      meta: { actorName: actorName(entry.actor), ...entry.meta } as Prisma.InputJsonValue,
    },
  });
}
