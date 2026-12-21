// Writes to ElectionAccessLog, the append-only election log. The report and
// the voter record (ELEC-12, ELEC-14) read it back. Rows are never updated or
// deleted.

import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { SafePerson } from "@/schema/personSchema";
import { BrowserInfo, deviceMeta, RequestDevice } from "./device";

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
  | "ELECTION_CLOSED"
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

//------------------------------------------------------------------------------
// The voter's own events (ELEC-07, ELEC-08)

/** Events on the voting page, and a vote recorded at the office. */
export type VoterLogEvent = "LINK_OPENED" | "IDENTITY_SUBMITTED" | "BALLOT_CAST";

/** One log row about a voter, with the device of the request in its own
 *  columns and the rest of it in `meta`. `actor` only for a vote recorded by
 *  staff at the office; the voter has no account.
 *
 *  Never pass a ballot id, a receipt code or anything chosen: this row names
 *  the voter, so any of those would link the voter to their ballot. */
export function logVoterEvent(
  client: Client,
  entry: {
    electionId: string;
    voterId: string;
    event: VoterLogEvent;
    device: RequestDevice | null;
    browser?: BrowserInfo;
    actor?: Pick<SafePerson, "id" | "firstName" | "lastName">;
    meta?: Record<string, unknown>;
  }
) {
  return client.electionAccessLog.create({
    data: {
      electionId: entry.electionId,
      voterId: entry.voterId,
      event: entry.event,
      actorId: entry.actor?.id ?? null,
      ip: entry.device?.ip ?? null,
      userAgent: entry.device?.userAgent ?? null,
      country: entry.device?.country ?? null,
      city: entry.device?.city ?? null,
      meta: {
        ...(entry.actor ? { actorName: actorName(entry.actor) } : {}),
        ...deviceMeta(entry.device, entry.browser),
        ...entry.meta,
      } as Prisma.InputJsonValue,
    },
  });
}
