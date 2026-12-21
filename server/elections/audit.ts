// Writes to ElectionAccessLog, the append-only election log, and the
// suspicious-activity report that reads it back (ELEC-12; the voter record of
// ELEC-14 will too). Rows are never updated or deleted.

import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { SafePerson } from "@/schema/personSchema";
import { errorMSG } from "@/utils/messages";
import { BrowserInfo, deviceMeta, RequestDevice } from "./device";
import { buildReport, REPORT_EVENTS, ReportEvent, SuspiciousReport } from "./suspicious";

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
  | "RESULTS_PUBLISHED"
  | "LINK_COPIED"
  | "LINK_WHATSAPP"
  | "LINK_REISSUED"
  | "LINKS_EXPORTED"
  | "REPORT_VIEWED"
  // The voter record (ELEC-14): by an admin or an inspector.
  | "VOTER_VIEWED"
  | "VOTER_REFERRED"
  // By an inspector on their own page, not an admin; same shape of row.
  | "INSPECTOR_KEY_SET"
  | "EVIDENCE_OPENED"
  | "EVIDENCE_REVIEWED"
  | "VOTE_ANNULLED"
  | "VOTE_RESTORED";

type Client = Prisma.TransactionClient | typeof db;

export function actorName(actor: Pick<SafePerson, "firstName" | "lastName">): string {
  return `${actor.firstName} ${actor.lastName}`.trim();
}

/** One log row by an admin (or an inspector, for their own events). The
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

//------------------------------------------------------------------------------
// The suspicious-activity report (ELEC-12)

const text = (meta: Record<string, unknown>, key: string): string | null =>
  typeof meta[key] === "string" ? (meta[key] as string) : null;

/** The report of an election, built from its log, without logging the view:
 *  the voter record uses it for the flags of one voter. Reads the log's own
 *  columns and a few named fields of its meta, never the sealed ones. */
export async function buildElectionReport(electionId: string): Promise<SuspiciousReport> {
  const [rows, voters] = await Promise.all([
    db.electionAccessLog.findMany({
      where: { electionId, event: { in: [...REPORT_EVENTS] } },
      select: {
        voterId: true,
        event: true,
        at: true,
        ip: true,
        userAgent: true,
        country: true,
        city: true,
        meta: true,
      },
      orderBy: { at: "asc" },
    }),
    db.electionVoter.findMany({
      where: { electionId },
      select: { id: true, personName: true, plaques: true, votedAt: true, annulledAt: true },
    }),
  ]);

  const events: ReportEvent[] = rows.map((row) => {
    const meta =
      row.meta && typeof row.meta === "object" && !Array.isArray(row.meta)
        ? (row.meta as Record<string, unknown>)
        : {};
    return {
      voterId: row.voterId,
      event: row.event,
      at: row.at,
      ip: row.ip,
      userAgent: row.userAgent,
      country: row.country,
      city: row.city,
      actorName: text(meta, "actorName"),
      channel: text(meta, "channel"),
      device: text(meta, "device"),
      reason: text(meta, "reason"),
    };
  });
  return buildReport(events, voters);
}

/** The report, available from opening on (during voting too, so cheating can
 *  be caught in time), to an admin or an inspector of the election. Every
 *  view is logged as REPORT_VIEWED with who viewed it, before the report is
 *  returned. */
export async function viewSuspiciousReport(
  electionId: string,
  actor: Pick<SafePerson, "id" | "firstName" | "lastName">
): Promise<SuspiciousReport & { flags: number }> {
  const election = await db.election.findUnique({
    where: { id: electionId },
    select: { id: true, status: true },
  });
  if (!election) throw new Error(errorMSG.electionNotFound);
  if (election.status === "DRAFT") throw new Error(errorMSG.electionNotStarted);

  const report = await buildElectionReport(electionId);
  const flags =
    report.sameDevice.length + report.afterCopy.length + report.repeated.length + report.abroad.length;

  await logAdminEvent(db, {
    electionId,
    event: "REPORT_VIEWED",
    actor,
    meta: { flags },
  });
  return { ...report, flags };
}
