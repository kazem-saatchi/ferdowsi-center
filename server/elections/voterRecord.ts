// The voter record (ELEC-14): one voter of one election in detail, for an
// admin (Voters, Send links, Log and Report tabs) and for an inspector of the
// election (their page in the owner portal). The same record for both, except
// what only an inspector may use: their own sealed copy of the ballot link,
// for the annul and restore of annul.ts.
//
// What it never holds: a choice, a ballot id or receipt code, the evidence in
// the clear, or anything of the log's meta beyond named fields. Every view is
// logged (VOTER_VIEWED) with who viewed it, before the record is returned.
//
// Also here: the admin's referral to the inspectors, and the inspector's own
// evidence actions (fetching their sealed copies to open in the browser, and
// the review they record afterwards).

import { db } from "@/lib/db";
import { ElectionInspector, ElectionStatus, Prisma, VoteChannel, VoteWeighting } from "@prisma/client";
import {
  ReferVoterData,
  referVoterSchema,
  ReviewEvidenceData,
  reviewEvidenceSchema,
  VoterRecordData,
  voterRecordSchema,
} from "@/schema/electionSchema";
import { SafePerson } from "@/schema/personSchema";
import { parseOrThrow } from "@/server/validation";
import {
  earlierAnnulmentOf,
  hasVoted,
  LinkStatus,
  linkStatus,
  voteCounts,
} from "@/lib/election/linkStatus";
import { describeLogMeta } from "@/lib/election/logEvents";
import { onFileIdKind, OnFileIdKind } from "@/lib/election/evidence";
import { parseProxyDoc, ProxyDocInfo } from "@/lib/election/proxyDoc";
import { errorMSG, successMSG } from "@/utils/messages";
import { buildElectionReport, logAdminEvent } from "./audit";
import type { AbroadFlag, AfterCopyFlag, FlaggedVoter, RepeatFlag } from "./suspicious";
import { acceptsVotes } from "./voting";

type Actor = Pick<SafePerson, "id" | "firstName" | "lastName">;

/** When an inspector may annul or restore a vote (annul.ts), and an admin
 *  refer a voter to them: only while the election is OPEN. Once it is
 *  closed an admin sees each candidate's totals, so an annul or a restore
 *  then would let them diff the totals before and after against the log
 *  row that names the voter, and learn that vote. Opening and reviewing
 *  evidence stay allowed after closing: they change no total. */
export const ANNUL_STATUSES: readonly ElectionStatus[] = ["OPEN"];

/** Who is looking: an admin (ADMIN only, through adminWriteAction since the
 *  view is logged) or an inspector of the voter's election. */
export type RecordViewer =
  | { kind: "ADMIN" }
  | { kind: "INSPECTOR"; inspector: Pick<ElectionInspector, "id" | "electionId"> };

type Meta = Record<string, unknown>;
const metaOf = (meta: Prisma.JsonValue | null): Meta =>
  meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as Meta) : {};
const str = (meta: Meta, key: string): string | null =>
  typeof meta[key] === "string" && (meta[key] as string).trim() ? (meta[key] as string) : null;

//------------------------------------------------------------------------------
// The record

export interface RecordEntry {
  id: string;
  at: Date;
  event: string;
  /** The admin, inspector or office staff; null for the voter. */
  actorName: string | null;
  /** One line from named fields of the meta (lib/election/logEvents.ts). */
  details: string;
}

/** One request of the voter's own, with what it said about the device. */
export interface TimelineEntry extends RecordEntry {
  ip: string | null;
  country: string | null;
  city: string | null;
  /** "Android 13 · Chrome · SM-A525F" */
  device: string | null;
  model: string | null;
  language: string | null;
  timeZone: string | null;
  screen: string | null;
  userAgent: string | null;
}

export interface RelatedVoter {
  id: string;
  personName: string;
  plaques: number[];
  /** The same IP and the same user agent at least once, not only the IP. */
  sameDevice: boolean;
  events: { event: string; at: Date; ip: string; sameDevice: boolean }[];
}

export interface VoterFlags {
  sameDevice: {
    ip: string;
    device: string | null;
    from: Date;
    to: Date;
    ballots: number;
    others: FlaggedVoter[];
  }[];
  afterCopy: AfterCopyFlag[];
  repeated: RepeatFlag | null;
  abroad: AbroadFlag[];
}

export interface VoterRecord {
  voterId: string;
  viewer: "ADMIN" | "INSPECTOR";
  viewedAt: Date;
  election: {
    id: string;
    title: string;
    status: ElectionStatus;
    weighting: VoteWeighting;
    closesAt: Date;
    /** Taking votes now: a revote is possible only then. */
    acceptsVotes: boolean;
  };
  inspectors: string[];
  owner: {
    personId: string;
    personName: string;
    /** Person.IdNumber: "در سامانه". */
    idOnFile: string | null;
    idOnFileKind: OnFileIdKind | null;
    plaques: number[];
    unitCount: number;
    area: number;
    weight: number;
    phoneOne: string | null;
    phoneTwo: string | null;
  };
  link: {
    /** Where the link goes: the roll's phone, or the one a reissue set. */
    phone: string | null;
    phoneChange: { from: string | null; to: string; at: Date } | null;
    tokenVersion: number;
    status: LinkStatus;
    /** Copy, WhatsApp and a new link still make sense. */
    canSend: boolean;
    firstSentAt: Date | null;
    lastSentAt: Date | null;
    sendCount: number;
    firstOpenedAt: Date | null;
  };
  referral: { at: Date; byName: string | null; note: string | null } | null;
  /** The vote on the row now. Never what was chosen. */
  vote: {
    votedAt: Date;
    channel: VoteChannel | null;
    counts: boolean;
    castIp: string | null;
    castCountry: string | null;
    castCity: string | null;
    castDevice: string | null;
    /** IN_PERSON and PROXY: who recorded it at the office. */
    staffName: string | null;
    proxy: { personName: string | null; doc: ProxyDocInfo | null } | null;
  } | null;
  annulment: {
    at: Date;
    byName: string | null;
    reason: string | null;
    revoteAllowed: boolean;
    /** With a revote: the annulled vote, moved into the log. */
    previous: { votedAt: Date | null; channel: VoteChannel | null } | null;
  } | null;
  /** Annulments whose revote was used, oldest first: the owner voted again
   *  on the new link, which took the annulment off the row (it is in the
   *  BALLOT_CAST log row of that vote). Their ballots stay annulled. */
  earlierAnnulments: { at: Date | null; byName: string | null; reason: string | null }[];
  evidence: {
    /** When the evidence now on the row was entered. Never the values. */
    at: Date | null;
    /** Identity steps sent online, and evidence recorded at the office. */
    submissions: number;
  };
  linkHistory: RecordEntry[];
  timeline: TimelineEntry[];
  /** Referrals, evidence openings and reviews, annulments and restores. */
  reviews: RecordEntry[];
  views: { count: number; recent: { at: Date; actorName: string | null }[] };
  related: RelatedVoter[];
  flags: VoterFlags;
  /** Only for an inspector: what their browser needs for annul and restore. */
  inspector: {
    inspectorId: string;
    /** Their own copy of the sealed {ballotId, nonce}; opens only with their key. */
    sealedBallot: string | null;
    /** SHA-256(voterId|ballotId|nonce), so the browser can say whether the
     *  key file opened the right ballot before anything is sent. */
    ballotCheck: string | null;
    canAnnul: boolean;
    canRestore: boolean;
    /** Why restore is not offered, when the voter is annulled. */
    restoreBlocked: "STATUS" | "NO_KEY_COPY" | null;
  } | null;
}

const VOTER_EVENTS = {
  link: new Set(["LINK_COPIED", "LINK_WHATSAPP", "LINK_REISSUED"]),
  timeline: new Set(["LINK_OPENED", "IDENTITY_SUBMITTED", "BALLOT_CAST"]),
  reviews: new Set([
    "VOTER_REFERRED",
    "EVIDENCE_OPENED",
    "EVIDENCE_REVIEWED",
    "VOTE_ANNULLED",
    "VOTE_RESTORED",
  ]),
};

const RELATED_EVENTS = ["LINK_OPENED", "BALLOT_CAST"];
const RELATED_LIMIT = 500;

/** Finds the voter of `electionId`, or refuses. */
async function findVoter(electionId: string, voterId: string) {
  const voter = await db.electionVoter.findUnique({
    where: { id: voterId },
    include: { election: true },
  });
  if (!voter || voter.electionId !== electionId) throw new Error(errorMSG.voterNotFound);
  return voter;
}

function entry(row: { id: string; at: Date; event: string; meta: Prisma.JsonValue }): RecordEntry {
  const meta = metaOf(row.meta);
  return {
    id: row.id,
    at: row.at,
    event: row.event,
    actorName: str(meta, "actorName"),
    details: describeLogMeta(row.event, meta),
  };
}

/** Other voters whose link was opened, or whose vote came, from an IP this
 *  voter used, and whether the user agent was the same too. Office votes
 *  are left out: their row holds the office computer, the same for all. */
export async function relatedVoters(electionId: string, voterId: string): Promise<RelatedVoter[]> {
  const mine = await db.electionAccessLog.findMany({
    where: {
      electionId,
      voterId,
      event: { in: Array.from(VOTER_EVENTS.timeline) },
      actorId: null,
      ip: { not: null },
    },
    select: { ip: true, userAgent: true },
  });
  const ips = Array.from(new Set(mine.map((r) => r.ip!)));
  if (ips.length === 0) return [];
  const devices = new Set(mine.map((r) => `${r.ip}\n${r.userAgent ?? ""}`));

  const rows = await db.electionAccessLog.findMany({
    where: {
      electionId,
      event: { in: RELATED_EVENTS },
      actorId: null,
      ip: { in: ips },
      voterId: { not: voterId },
    },
    select: { voterId: true, event: true, at: true, ip: true, userAgent: true },
    orderBy: { at: "asc" },
    take: RELATED_LIMIT,
  });
  const others = Array.from(new Set(rows.map((r) => r.voterId).filter((id): id is string => !!id)));
  if (others.length === 0) return [];
  const voters = await db.electionVoter.findMany({
    where: { id: { in: others } },
    select: { id: true, personName: true, plaques: true },
  });
  const byId = new Map(voters.map((v) => [v.id, v]));

  const related = new Map<string, RelatedVoter>();
  for (const row of rows) {
    const voter = row.voterId ? byId.get(row.voterId) : undefined;
    if (!voter) continue;
    const sameDevice = devices.has(`${row.ip}\n${row.userAgent ?? ""}`);
    const found = related.get(voter.id) ?? {
      id: voter.id,
      personName: voter.personName,
      plaques: voter.plaques,
      sameDevice: false,
      events: [],
    };
    found.sameDevice ||= sameDevice;
    found.events.push({ event: row.event, at: row.at, ip: row.ip!, sameDevice });
    related.set(voter.id, found);
  }
  return Array.from(related.values()).sort(
    (a, b) =>
      Number(b.sameDevice) - Number(a.sameDevice) ||
      a.events[0].at.getTime() - b.events[0].at.getTime()
  );
}

/** The flags of the suspicious-activity report that involve this voter. */
export async function voterFlags(electionId: string, voterId: string): Promise<VoterFlags> {
  const report = await buildElectionReport(electionId);
  return {
    sameDevice: report.sameDevice
      .filter((f) => f.voterIds.includes(voterId))
      .map((f) => ({
        ip: f.ip,
        device: f.device,
        from: f.from,
        to: f.to,
        ballots: f.ballots,
        others: f.voterIds
          .filter((id) => id !== voterId)
          .map((id) => report.voters[id])
          .filter((v): v is FlaggedVoter => !!v),
      })),
    afterCopy: report.afterCopy.filter((f) => f.voterId === voterId),
    repeated: report.repeated.find((f) => f.voterId === voterId) ?? null,
    abroad: report.abroad.filter((f) => f.voterId === voterId),
  };
}

const date = (value: unknown): Date | null => {
  if (typeof value !== "string") return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** One voter's record for `viewer`, logged as VOTER_VIEWED before it is
 *  returned. */
export async function viewVoterRecord(
  data: VoterRecordData,
  viewer: RecordViewer,
  actor: Actor,
  now: Date = new Date()
): Promise<VoterRecord> {
  const input = parseOrThrow(voterRecordSchema, data);
  if (viewer.kind === "INSPECTOR" && viewer.inspector.electionId !== input.electionId) {
    throw new Error(errorMSG.notElectionInspector);
  }
  const voter = await findVoter(input.electionId, input.voterId);
  const { election } = voter;

  const [person, rows, exports, inspectors, related, flags] = await Promise.all([
    db.person.findUnique({
      where: { id: voter.personId },
      select: { IdNumber: true, phoneOne: true, phoneTwo: true },
    }),
    db.electionAccessLog.findMany({
      where: { electionId: election.id, voterId: voter.id },
      select: {
        id: true,
        at: true,
        event: true,
        actorId: true,
        ip: true,
        userAgent: true,
        country: true,
        city: true,
        meta: true,
      },
      orderBy: [{ at: "asc" }, { id: "asc" }],
    }),
    // An sms.ir file names nobody in its row; it is listed with every voter.
    db.electionAccessLog.findMany({
      where: { electionId: election.id, event: "LINKS_EXPORTED" },
      select: { id: true, at: true, event: true, meta: true },
      orderBy: { at: "asc" },
    }),
    db.electionInspector.findMany({
      where: { electionId: election.id },
      select: { id: true, personName: true },
      orderBy: { personName: "asc" },
    }),
    relatedVoters(election.id, voter.id),
    voterFlags(election.id, voter.id),
  ]);

  const timeline: TimelineEntry[] = [];
  const reviews: RecordEntry[] = [];
  const linkHistory: RecordEntry[] = exports.map(entry);
  const views: { at: Date; actorName: string | null }[] = [];
  let submissions = 0;
  let staffName: string | null = null;
  let phoneChange: VoterRecord["link"]["phoneChange"] = null;
  let referralBy: string | null = null;
  let lastAnnul: Meta | null = null;
  const earlierAnnulments: ReturnType<typeof earlierAnnulmentOf>[] = [];

  for (const row of rows) {
    const meta = metaOf(row.meta);
    if (VOTER_EVENTS.timeline.has(row.event)) {
      timeline.push({
        ...entry(row),
        ip: row.ip,
        country: row.country,
        city: row.city,
        userAgent: row.userAgent,
        device: str(meta, "device"),
        model: str(meta, "model"),
        language: str(meta, "acceptLanguage"),
        timeZone: str(meta, "timeZone"),
        screen: str(meta, "screen"),
      });
      if (row.event === "IDENTITY_SUBMITTED") submissions++;
      if (row.event === "BALLOT_CAST" && row.actorId) {
        // An office vote: the evidence was recorded with it, by this person.
        submissions++;
        staffName = str(meta, "actorName");
      }
      if (row.event === "BALLOT_CAST" && !row.actorId) staffName = null;
      if (row.event === "BALLOT_CAST") earlierAnnulments.push(earlierAnnulmentOf(row.meta));
    } else if (VOTER_EVENTS.link.has(row.event)) {
      linkHistory.push(entry(row));
      const to = str(meta, "newPhone");
      if (row.event === "LINK_REISSUED" && to) {
        phoneChange = { from: str(meta, "oldPhone"), to, at: row.at };
      }
    } else if (VOTER_EVENTS.reviews.has(row.event)) {
      reviews.push(entry(row));
      if (row.event === "VOTER_REFERRED") referralBy = str(meta, "actorName");
      if (row.event === "VOTE_ANNULLED") lastAnnul = meta;
    } else if (row.event === "VOTER_VIEWED") {
      views.push({ at: row.at, actorName: str(meta, "actorName") });
    }
  }
  linkHistory.sort((a, b) => a.at.getTime() - b.at.getTime());

  const inspectorName = new Map(inspectors.map((i) => [i.id, i.personName]));
  const moved = lastAnnul ? metaOf((lastAnnul as Meta).moved as Prisma.JsonValue) : null;
  const sealed = (value: Prisma.JsonValue | null, id: string): string | null => {
    const copy = metaOf(value)[id];
    return typeof copy === "string" ? copy : null;
  };

  let inspectorPart: VoterRecord["inspector"] = null;
  if (viewer.kind === "INSPECTOR") {
    const myBallot = sealed(voter.sealedBallot, viewer.inspector.id);
    const statusOk = ANNUL_STATUSES.includes(election.status);
    // A vote cast after an annulment with a revote cleared that annulment
    // from the row, so it is annulled like any vote. The earlier annulment
    // is not restorable: its ballot link is no longer on the row.
    inspectorPart = {
      inspectorId: viewer.inspector.id,
      sealedBallot: myBallot,
      ballotCheck: voter.ballotCheck,
      canAnnul: statusOk && !voter.annulledAt && voter.votedAt !== null && !!myBallot,
      canRestore: statusOk && !!voter.annulledAt && !!myBallot,
      restoreBlocked: !voter.annulledAt
        ? null
        : !statusOk
          ? "STATUS"
          : !myBallot
            ? "NO_KEY_COPY"
            : null,
    };
  }

  const record: VoterRecord = {
    voterId: voter.id,
    viewer: viewer.kind,
    viewedAt: now,
    election: {
      id: election.id,
      title: election.title,
      status: election.status,
      weighting: election.weighting,
      closesAt: election.closesAt,
      acceptsVotes: acceptsVotes(election, now),
    },
    inspectors: inspectors.map((i) => i.personName),
    owner: {
      personId: voter.personId,
      personName: voter.personName,
      idOnFile: person?.IdNumber ?? null,
      idOnFileKind: person ? onFileIdKind(person.IdNumber) : null,
      plaques: voter.plaques,
      unitCount: voter.unitCount,
      area: voter.area,
      weight: voter.weight,
      phoneOne: person?.phoneOne || null,
      phoneTwo: person?.phoneTwo || null,
    },
    link: {
      phone: voter.phone || null,
      phoneChange,
      tokenVersion: voter.tokenVersion,
      status: linkStatus(voter),
      canSend: election.status === "OPEN" && !hasVoted(voter),
      firstSentAt: voter.firstSentAt,
      lastSentAt: voter.lastSentAt,
      sendCount: voter.sendCount,
      firstOpenedAt: voter.firstOpenedAt,
    },
    referral: voter.referredAt
      ? { at: voter.referredAt, byName: referralBy, note: voter.referNote }
      : null,
    vote: voter.votedAt
      ? {
          votedAt: voter.votedAt,
          channel: voter.channel,
          counts: voteCounts(voter),
          castIp: voter.castIp,
          castCountry: voter.castCountry,
          castCity: voter.castCity,
          castDevice: voter.castDevice,
          staffName: voter.channel && voter.channel !== "ONLINE" ? staffName : null,
          proxy:
            voter.channel === "PROXY"
              ? { personName: voter.proxyName, doc: parseProxyDoc(voter.proxyDocInfo) }
              : null,
        }
      : null,
    annulment: voter.annulledAt
      ? {
          at: voter.annulledAt,
          byName: voter.annulledBy ? inspectorName.get(voter.annulledBy) ?? null : null,
          reason: voter.annulReason,
          revoteAllowed: voter.revoteAllowed,
          previous:
            voter.revoteAllowed && moved
              ? {
                  votedAt: date(moved.votedAt),
                  channel: (str(moved, "channel") as VoteChannel | null) ?? null,
                }
              : null,
        }
      : null,
    earlierAnnulments: earlierAnnulments
      .filter((a): a is NonNullable<typeof a> => a !== null)
      .map((a) => ({
        at: a.annulledAt,
        byName: a.annulledBy ? inspectorName.get(a.annulledBy) ?? null : null,
        reason: a.annulReason,
      })),
    evidence: { at: voter.evidenceAt, submissions },
    linkHistory,
    timeline,
    reviews,
    views: { count: views.length, recent: views.slice(-10).reverse() },
    related,
    flags,
    inspector: inspectorPart,
  };

  await logAdminEvent(db, {
    electionId: election.id,
    voterId: voter.id,
    event: "VOTER_VIEWED",
    actor,
    meta: {
      personName: voter.personName,
      ...(viewer.kind === "INSPECTOR" ? { inspectorId: viewer.inspector.id } : {}),
    },
  });
  return record;
}

//------------------------------------------------------------------------------
// Referral to the inspectors (admin)

/** Statuses in which a referred voter can still be annulled by an
 *  inspector: a referral after that would lead nowhere. */
const REFER_STATUSES: readonly ElectionStatus[] = ANNUL_STATUSES;

/** "ارجاع به بازرس": sets referredAt, referredBy (the admin) and the note,
 *  which put the voter at the top of the inspectors' list, and logs
 *  VOTER_REFERRED. A second referral replaces the note; the log keeps both. */
export async function referVoter(
  data: ReferVoterData,
  actor: Actor,
  now: Date = new Date()
): Promise<{ message: string }> {
  const input = parseOrThrow(referVoterSchema, data);
  const voter = await findVoter(input.electionId, input.voterId);
  if (!REFER_STATUSES.includes(voter.election.status)) {
    throw new Error(errorMSG.referOnlyAfterOpen);
  }
  await db.$transaction(async (tx) => {
    await tx.electionVoter.update({
      where: { id: voter.id },
      data: { referredAt: now, referredBy: actor.id, referNote: input.note },
    });
    await logAdminEvent(tx, {
      electionId: voter.electionId,
      voterId: voter.id,
      event: "VOTER_REFERRED",
      actor,
      meta: { personName: voter.personName, note: input.note },
    });
  });
  return { message: successMSG.voterReferred };
}

//------------------------------------------------------------------------------
// Identity evidence (inspector)

export interface SealedEvidenceCopy {
  /** The inspector's own sealed box; opens only with their key file. */
  sealed: string;
  /** The evidence now on the voter row, or an earlier one from the log. */
  current: boolean;
  /** When it was replaced or moved, if the log says. The box holds its own
   *  time (declaredAt or seenAt). */
  at: Date | null;
}

/** The inspector's own sealed copies of this voter's evidence: the one on the
 *  row, and every earlier one the log kept (an identity step sent again, an
 *  office vote over online evidence, a revote, a restore). Logged as
 *  EVIDENCE_OPENED before returning. Only sealed boxes leave the server; the
 *  browser opens them with the key file, and the values never come back. */
export async function openEvidence(
  data: VoterRecordData,
  inspector: Pick<ElectionInspector, "id" | "electionId">,
  actor: Actor
): Promise<{ copies: SealedEvidenceCopy[] }> {
  const input = parseOrThrow(voterRecordSchema, data);
  if (inspector.electionId !== input.electionId) throw new Error(errorMSG.notElectionInspector);
  const voter = await findVoter(input.electionId, input.voterId);

  const rows = await db.electionAccessLog.findMany({
    where: {
      electionId: voter.electionId,
      voterId: voter.id,
      event: { in: ["IDENTITY_SUBMITTED", "BALLOT_CAST", "VOTE_ANNULLED", "VOTE_RESTORED"] },
    },
    select: { event: true, at: true, meta: true },
    orderBy: { at: "asc" },
  });

  const copies: SealedEvidenceCopy[] = [];
  const seen = new Set<string>();
  const add = (box: unknown, current: boolean, at: Date | null) => {
    const sealed = metaOf(box as Prisma.JsonValue)[inspector.id];
    if (typeof sealed !== "string" || seen.has(sealed)) return;
    seen.add(sealed);
    copies.push({ sealed, current, at });
  };
  add(voter.evidence, true, voter.evidenceAt);
  for (const row of rows) {
    const meta = metaOf(row.meta);
    if (row.event === "VOTE_ANNULLED") {
      const moved = metaOf(meta.moved as Prisma.JsonValue);
      add(moved.evidence, false, row.at);
    } else {
      add(meta.sealedPrevious, false, row.at);
    }
  }
  if (copies.length === 0) throw new Error(errorMSG.evidenceNone);

  await logAdminEvent(db, {
    electionId: voter.electionId,
    voterId: voter.id,
    event: "EVIDENCE_OPENED",
    actor,
    meta: { inspectorId: inspector.id, personName: voter.personName, copies: copies.length },
  });
  return { copies };
}

/** The inspector's conclusion after comparing the evidence with the owner's
 *  ID card: the result and a note, never the values. */
export async function reviewEvidence(
  data: ReviewEvidenceData,
  inspector: Pick<ElectionInspector, "id" | "electionId">,
  actor: Actor
): Promise<{ message: string }> {
  const input = parseOrThrow(reviewEvidenceSchema, data);
  if (inspector.electionId !== input.electionId) throw new Error(errorMSG.notElectionInspector);
  const voter = await findVoter(input.electionId, input.voterId);
  await logAdminEvent(db, {
    electionId: voter.electionId,
    voterId: voter.id,
    event: "EVIDENCE_REVIEWED",
    actor,
    meta: {
      inspectorId: inspector.id,
      personName: voter.personName,
      result: input.result,
      ...(input.note ? { note: input.note } : {}),
    },
  });
  return { message: successMSG.evidenceReviewed };
}

//------------------------------------------------------------------------------
// The inspector's voter list (after opening)

export interface InspectorVoterRow {
  id: string;
  personName: string;
  plaques: number[];
  weight: number;
  status: LinkStatus;
  channel: VoteChannel | null;
  /** Has a vote that counts now. */
  voted: boolean;
  annulled: boolean;
  revoteAllowed: boolean;
  proxyName: string | null;
  referral: { at: Date; byName: string | null; note: string | null } | null;
}

export interface InspectorVoterList {
  rows: InspectorVoterRow[];
  totals: { voters: number; voted: number; annulled: number; referred: number };
}

/** Every voter of the election, referred ones first (latest referral on
 *  top), then by name. Participation only, like the admins' Voters tab. */
export async function listInspectorVoters(electionId: string): Promise<InspectorVoterList> {
  const election = await db.election.findUnique({
    where: { id: electionId },
    select: { status: true },
  });
  if (!election) throw new Error(errorMSG.electionNotFound);
  if (election.status === "DRAFT") throw new Error(errorMSG.electionNotStarted);

  const [voters, referrals] = await Promise.all([
    db.electionVoter.findMany({
      where: { electionId },
      select: {
        id: true,
        personName: true,
        plaques: true,
        weight: true,
        lastSentAt: true,
        firstOpenedAt: true,
        votedAt: true,
        channel: true,
        annulledAt: true,
        revoteAllowed: true,
        proxyName: true,
        referredAt: true,
        referNote: true,
      },
      orderBy: { personName: "asc" },
    }),
    db.electionAccessLog.findMany({
      where: { electionId, event: "VOTER_REFERRED" },
      select: { voterId: true, meta: true },
      orderBy: { at: "asc" },
    }),
  ]);
  // Later rows win: the latest referral's admin.
  const referredBy = new Map(
    referrals.map((r) => [r.voterId ?? "", str(metaOf(r.meta), "actorName")])
  );

  const rows: InspectorVoterRow[] = voters.map((v) => ({
    id: v.id,
    personName: v.personName,
    plaques: v.plaques,
    weight: v.weight,
    status: linkStatus(v),
    channel: v.votedAt ? v.channel : null,
    voted: voteCounts(v),
    annulled: v.annulledAt !== null,
    revoteAllowed: v.revoteAllowed,
    proxyName: v.votedAt ? v.proxyName : null,
    referral: v.referredAt
      ? { at: v.referredAt, byName: referredBy.get(v.id) ?? null, note: v.referNote }
      : null,
  }));
  rows.sort((a, b) => {
    if (!!a.referral !== !!b.referral) return a.referral ? -1 : 1;
    if (a.referral && b.referral) return b.referral.at.getTime() - a.referral.at.getTime();
    return 0; // already by name
  });
  return {
    rows,
    totals: {
      voters: rows.length,
      voted: rows.filter((r) => r.voted).length,
      annulled: rows.filter((r) => r.annulled).length,
      referred: rows.filter((r) => r.referral).length,
    },
  };
}
