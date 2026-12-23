// Election reads for the admin pages (ELEC-02 to ELEC-05, the log of ELEC-12)
// and the inspector page (ELEC-04). Kept apart from the modules that write,
// like the other domains' queries.ts, so the read actions stay plain reads. The admin ones
// are ADMIN only, and MANAGER's too once the results are published
// (electionAdminReadAction); the inspector ones say so.

import { db } from "@/lib/db";
import {
  ElectionCandidate,
  ElectionStatus,
  Prisma,
  ShopType,
  VoteChannel,
  VoteWeighting,
} from "@prisma/client";
import { normalizeForSearch } from "@/utils/formatNumber";
import { errorMSG } from "@/utils/messages";
import { normalizeMobile } from "@/server/persons/phone";
import { hasVoted, LinkStatus, linkStatus, voteCounts } from "@/lib/election/linkStatus";
import { describeLogMeta } from "@/lib/election/logEvents";
import { ElectionLogData, electionLogSchema } from "@/schema/electionSchema";
import { parseOrThrow } from "@/lib/validation";
import { OpenChecks, openChecks } from "./openChecks";
import {
  buildRoll,
  findRollUnits,
  previewRollWeights,
  RollSummary,
  summarizeWeights,
  VOTING_UNIT_TYPES,
} from "./roll";

const votingUnits = { isActive: true, type: { in: [...VOTING_UNIT_TYPES] } };

//------------------------------------------------------------------------------
// Elections

export interface ElectionListRow {
  id: string;
  title: string;
  status: ElectionStatus;
  opensAt: Date;
  closesAt: Date;
  createdAt: Date;
  races: { title: string; seats: number }[];
  voters: number;
  voted: number;
  cancelReason: string | null;
}

/** Every election, newest first. `publishedOnly` for MANAGER, who sees an
 *  election only once its results are published. */
export async function listElections(
  { publishedOnly = false }: { publishedOnly?: boolean } = {}
): Promise<ElectionListRow[]> {
  const elections = await db.election.findMany({
    where: publishedOnly ? { status: "PUBLISHED" } : undefined,
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      title: true,
      status: true,
      opensAt: true,
      closesAt: true,
      createdAt: true,
      races: { select: { title: true, seats: true }, orderBy: { sortOrder: "asc" } },
      _count: { select: { voters: true } },
    },
  });
  const ids = elections.map((election) => election.id);
  if (ids.length === 0) return [];

  // Participation is a count of who voted, never what: safe before closing.
  const [voted, cancels] = await Promise.all([
    db.electionVoter.groupBy({
      by: ["electionId"],
      where: {
        electionId: { in: ids },
        votedAt: { not: null },
        OR: [{ annulledAt: null }, { revoteAllowed: true }],
      },
      _count: { _all: true },
    }),
    db.electionAccessLog.findMany({
      where: { electionId: { in: ids }, event: "ELECTION_CANCELLED" },
      select: { electionId: true, meta: true },
    }),
  ]);
  const votedBy = new Map(voted.map((row) => [row.electionId, row._count._all]));
  const reasonBy = new Map(
    cancels.map((row) => [
      row.electionId,
      String((row.meta as { reason?: unknown } | null)?.reason ?? ""),
    ])
  );

  return elections.map(({ _count, ...election }) => ({
    ...election,
    voters: _count.voters,
    voted: votedBy.get(election.id) ?? 0,
    cancelReason: reasonBy.get(election.id) ?? null,
  }));
}

export async function getElectionDetail(electionId: string) {
  const election = await db.election.findUnique({
    where: { id: electionId },
    include: {
      races: {
        orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
        include: { candidates: { select: { withdrawn: true } } },
      },
    },
  });
  if (!election) throw new Error(errorMSG.electionNotFound);

  const { races, ...rest } = election;
  return {
    ...rest,
    races: races.map(({ candidates, ...race }) => ({
      ...race,
      candidateCount: candidates.length,
      withdrawnCount: candidates.filter((c) => c.withdrawn).length,
    })),
  };
}

export type ElectionDetail = Awaited<ReturnType<typeof getElectionDetail>>;

/** The current roll counted both ways, for the weight switch. */
export async function getRollWeights(electionId: string): Promise<RollSummary> {
  const election = await db.election.findUnique({ where: { id: electionId } });
  if (!election) throw new Error(errorMSG.electionNotFound);
  return previewRollWeights(election.quorumPercent);
}


//------------------------------------------------------------------------------
// Inspectors

export interface InspectorRow {
  id: string;
  personId: string;
  personName: string;
  phone: string | null;
  keySetAt: Date | null;
  addedAt: Date | null;
}

/** The inspectors of an election with their key status. The public key
 *  itself stays on the server: the page only needs to know it is there. */
export async function listInspectors(electionId: string): Promise<InspectorRow[]> {
  const [inspectors, added] = await Promise.all([
    db.electionInspector.findMany({
      where: { electionId },
      select: { id: true, personId: true, personName: true, keySetAt: true },
      orderBy: { personName: "asc" },
    }),
    // ElectionInspector has no createdAt; the log has the moment.
    db.electionAccessLog.findMany({
      where: { electionId, event: "INSPECTOR_ADDED" },
      select: { at: true, meta: true },
      orderBy: { at: "asc" },
    }),
  ]);
  if (inspectors.length === 0) return [];

  const phones = await db.person.findMany({
    where: { id: { in: inspectors.map((i) => i.personId) } },
    select: { id: true, phoneOne: true },
  });
  const phoneBy = new Map(phones.map((p) => [p.id, p.phoneOne]));
  // Later rows win, so someone removed and added again shows the second time.
  const addedBy = new Map(
    added.map((row) => [
      String((row.meta as { personId?: unknown } | null)?.personId ?? ""),
      row.at,
    ])
  );

  return inspectors.map((inspector) => ({
    ...inspector,
    phone: phoneBy.get(inspector.personId) ?? null,
    addedAt: addedBy.get(inspector.personId) ?? null,
  }));
}

//------------------------------------------------------------------------------
// Candidates


/** Candidates in the order voters see them: sortOrder, then name. */
export function byBallotOrder<T extends { sortOrder: number; personName: string }>(
  rows: T[]
): T[] {
  return [...rows].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.personName.localeCompare(b.personName, "fa")
  );
}
export type CandidateRow = Pick<
  ElectionCandidate,
  | "id"
  | "raceId"
  | "ownerId"
  | "ownerName"
  | "personId"
  | "personName"
  | "isRepresentative"
  | "plaques"
  | "mandateInfo"
  | "bio"
  | "statement"
  | "withdrawn"
  | "withdrawnAt"
  | "sortOrder"
>;

const candidateSelect = {
  id: true,
  raceId: true,
  ownerId: true,
  ownerName: true,
  personId: true,
  personName: true,
  isRepresentative: true,
  plaques: true,
  mandateInfo: true,
  bio: true,
  statement: true,
  withdrawn: true,
  withdrawnAt: true,
  sortOrder: true,
} satisfies Prisma.ElectionCandidateSelect;

/** Every race of the election with its candidates in ballot order. */
export async function listCandidates(electionId: string) {
  const races = await db.electionRace.findMany({
    where: { electionId },
    orderBy: [{ sortOrder: "asc" }, { title: "asc" }],
    select: {
      id: true,
      title: true,
      seats: true,
      maxChoices: true,
      candidates: { select: candidateSelect },
    },
  });
  return races.map((race) => ({
    ...race,
    candidates: byBallotOrder<CandidateRow>(race.candidates),
  }));
}

export interface OwnerOption {
  ownerId: string;
  ownerName: string;
  units: { plaque: number; type: string; area: number }[];
  /** Last four digits of the national ID, enough to tell namesakes apart. */
  idTail: string;
}

/** Owners of active STORE and OFFICE units matching a name, a plaque or a
 *  national ID, each with all their voting units. */
export async function searchOwners(query: string, limit = 20): Promise<OwnerOption[]> {
  const word = normalizeForSearch(query).trim();
  if (!word) return [];
  const words = word.split(/\s+/);
  const arabic = (w: string) => w.replace(/ی/g, "ي").replace(/ک/g, "ك");
  const plaque = /^\d+$/.test(word) ? Number(word) : null;

  const matches = await db.shop.findMany({
    where: {
      ...votingUnits,
      OR: [
        {
          AND: words.map((w) => ({
            OR: [
              { ownerName: { contains: w, mode: "insensitive" as const } },
              { ownerName: { contains: arabic(w), mode: "insensitive" as const } },
            ],
          })),
        },
        { owner: { IdNumber: { contains: word } } },
        ...(plaque !== null && plaque <= 2_147_483_647 ? [{ plaque }] : []),
      ],
    },
    select: { ownerId: true },
    distinct: ["ownerId"],
    take: limit,
  });
  const ownerIds = matches.map((m) => m.ownerId);
  if (ownerIds.length === 0) return [];

  const units = await db.shop.findMany({
    where: { ...votingUnits, ownerId: { in: ownerIds } },
    select: {
      ownerId: true,
      ownerName: true,
      plaque: true,
      type: true,
      area: true,
      owner: { select: { IdNumber: true } },
    },
    orderBy: { plaque: "asc" },
  });

  const owners = new Map<string, OwnerOption>();
  for (const unit of units) {
    const owner = owners.get(unit.ownerId) ?? {
      ownerId: unit.ownerId,
      ownerName: unit.ownerName,
      units: [],
      idTail: unit.owner.IdNumber.slice(-4),
    };
    owner.units.push({ plaque: unit.plaque, type: unit.type, area: unit.area });
    owners.set(unit.ownerId, owner);
  }
  return Array.from(owners.values()).sort((a, b) =>
    a.ownerName.localeCompare(b.ownerName, "fa")
  );
}


//------------------------------------------------------------------------------
// Voters tab (ELEC-04)

export interface RollRow {
  /** ElectionVoter.id once open; the owner's person id in the live preview. */
  id: string;
  /** The owner, so the office can't pick them as their own representative. */
  personId: string;
  personName: string;
  plaques: number[];
  unitCount: number;
  area: number;
  weight: number;
  phone: string | null;
  /** False when the phone is missing or is not an Iranian mobile: no
   *  WhatsApp or SMS for this owner. */
  phoneOk: boolean;
  /** After opening only: whether and how they voted (participation, never
   *  the choice). */
  channel: VoteChannel | null;
  voted: boolean;
  annulled: boolean;
  /** After opening: may still vote (in person or by proxy at the office):
   *  not voted, or annulled with a revote allowed. */
  canVote: boolean;
}

export interface VoterRoll {
  /** False while DRAFT (live preview), true once the roll is frozen. */
  frozen: boolean;
  weighting: VoteWeighting;
  quorumPercent: number;
  rows: RollRow[];
  totals: {
    voters: number;
    units: number;
    unitsByType: Partial<Record<ShopType, number>>;
    totalWeight: number;
    quorumWeight: number;
    badPhones: number;
  };
  /** DRAFT only: what stands in the way of opening, and the warnings. */
  checks: OpenChecks | null;
  /** Once frozen: when, by whom, and the inspectors of that moment. */
  opened: { at: Date | null; by: string | null; inspectors: string[] } | null;
}

/** The roll for the Voters tab: while DRAFT, the live roll weighted the
 *  election's way, with the checks opening will run; once open, the frozen
 *  ElectionVoter rows. */
export async function getVoterRoll(electionId: string, now: Date = new Date()): Promise<VoterRoll> {
  const election = await db.election.findUnique({ where: { id: electionId } });
  if (!election) throw new Error(errorMSG.electionNotFound);
  const { weighting, quorumPercent } = election;

  if (election.status === "DRAFT") {
    const [units, races, inspectors] = await Promise.all([
      findRollUnits(),
      db.electionRace.findMany({
        where: { electionId },
        select: {
          title: true,
          seats: true,
          candidates: { where: { withdrawn: false }, select: { id: true } },
        },
      }),
      db.electionInspector.findMany({
        where: { electionId },
        select: { personName: true, keySetAt: true },
      }),
    ]);
    const owners = buildRoll(units, weighting);
    const rows: RollRow[] = owners.map((owner) => ({
      id: owner.ownerId,
      personId: owner.ownerId,
      personName: owner.ownerName,
      plaques: owner.plaques,
      unitCount: owner.unitCount,
      area: owner.area,
      weight: owner.weight,
      phone: owner.phone,
      phoneOk: normalizeMobile(owner.phone) !== null,
      channel: null,
      voted: false,
      annulled: false,
      canVote: false,
    }));
    const unitsByType: Partial<Record<ShopType, number>> = {};
    for (const unit of units) {
      if (!unit.isActive || !VOTING_UNIT_TYPES.includes(unit.type)) continue;
      unitsByType[unit.type] = (unitsByType[unit.type] ?? 0) + 1;
    }
    const weights = summarizeWeights(owners, weighting, quorumPercent);
    return {
      frozen: false,
      weighting,
      quorumPercent,
      rows,
      totals: {
        voters: rows.length,
        units: rows.reduce((sum, row) => sum + row.unitCount, 0),
        unitsByType,
        totalWeight: weights.totalWeight,
        quorumWeight: weights.quorumWeight,
        badPhones: rows.filter((row) => !row.phoneOk).length,
      },
      checks: openChecks({
        races: races.map((race) => ({
          title: race.title,
          seats: race.seats,
          candidates: race.candidates.length,
        })),
        closesAt: election.closesAt,
        inspectors: inspectors.map((i) => ({ personName: i.personName, hasKey: !!i.keySetAt })),
        voters: rows.length,
        now,
      }),
      opened: null,
    };
  }

  const [voters, openedLog] = await Promise.all([
    db.electionVoter.findMany({
      where: { electionId },
      select: {
        id: true,
        personId: true,
        personName: true,
        plaques: true,
        unitCount: true,
        area: true,
        weight: true,
        phone: true,
        channel: true,
        votedAt: true,
        annulledAt: true,
        revoteAllowed: true,
      },
      orderBy: { personName: "asc" },
    }),
    db.electionAccessLog.findFirst({
      where: { electionId, event: "ELECTION_OPENED" },
      select: { meta: true },
    }),
  ]);
  const rows: RollRow[] = voters.map((voter) => ({
    id: voter.id,
    personId: voter.personId,
    personName: voter.personName,
    plaques: voter.plaques,
    unitCount: voter.unitCount,
    area: voter.area,
    weight: voter.weight,
    phone: voter.phone || null,
    phoneOk: normalizeMobile(voter.phone) !== null,
    channel: voter.channel,
    voted: voteCounts(voter),
    annulled: voter.annulledAt !== null,
    canVote: !hasVoted(voter),
  }));
  const totalWeight = Math.round(rows.reduce((sum, row) => sum + row.weight, 0) * 100) / 100;
  const meta = (openedLog?.meta ?? {}) as { actorName?: unknown; inspectors?: unknown };
  return {
    frozen: true,
    weighting,
    quorumPercent,
    rows,
    totals: {
      voters: rows.length,
      units: rows.reduce((sum, row) => sum + row.unitCount, 0),
      unitsByType: {},
      totalWeight,
      quorumWeight: Math.round(totalWeight * quorumPercent) / 100,
      badPhones: rows.filter((row) => !row.phoneOk).length,
    },
    checks: null,
    opened: {
      at: election.openedAt,
      by: typeof meta.actorName === "string" ? meta.actorName : null,
      inspectors: Array.isArray(meta.inspectors) ? meta.inspectors.map(String) : [],
    },
  };
}

//------------------------------------------------------------------------------
// Send links tab (ELEC-05)

export interface LinkRow {
  id: string;
  personName: string;
  plaques: number[];
  phone: string | null;
  /** The phone as 09…, or null when WhatsApp and SMS cannot reach it. */
  mobile: string | null;
  status: LinkStatus;
  /** Whether copy, WhatsApp and a new link still make sense. */
  canSend: boolean;
  sendCount: number;
  lastSentAt: Date | null;
  channel: VoteChannel | null;
}

/** Every voter of an opened election with where their link stands. No token,
 *  hash or cipher leaves the server here: a link is produced only by a
 *  logged click (server/elections/links.ts). */
export async function listLinkVoters(electionId: string): Promise<LinkRow[]> {
  const voters = await db.electionVoter.findMany({
    where: { electionId },
    select: {
      id: true,
      personName: true,
      plaques: true,
      phone: true,
      sendCount: true,
      lastSentAt: true,
      firstOpenedAt: true,
      votedAt: true,
      annulledAt: true,
      revoteAllowed: true,
      channel: true,
    },
    orderBy: { personName: "asc" },
  });
  return voters.map((voter) => {
    const status = linkStatus(voter);
    return {
      id: voter.id,
      personName: voter.personName,
      plaques: voter.plaques,
      phone: voter.phone || null,
      mobile: normalizeMobile(voter.phone),
      status,
      canSend: !hasVoted(voter),
      sendCount: voter.sendCount,
      lastSentAt: voter.lastSentAt,
      channel: voter.channel,
    };
  });
}

//------------------------------------------------------------------------------
// Inspector page (ELEC-04, ELEC-14). Never ADMIN-gated: inspectors are often
// plain owners. Each read is scoped to the signed-in person's own rows.

export interface InspectionRow {
  electionId: string;
  title: string;
  status: ElectionStatus;
  opensAt: Date;
  closesAt: Date;
  keySetAt: Date | null;
  /** The other inspectors of the same election. */
  others: string[];
}

/** The elections `personId` inspects, newest first. An empty list for
 *  everyone else, which is how the portal decides whether to show «بازرسی». */
export async function listMyInspections(personId: string): Promise<InspectionRow[]> {
  const mine = await db.electionInspector.findMany({
    where: { personId },
    select: {
      keySetAt: true,
      election: {
        select: {
          id: true,
          title: true,
          status: true,
          opensAt: true,
          closesAt: true,
          createdAt: true,
          inspectors: { select: { personId: true, personName: true } },
        },
      },
    },
  });
  return mine
    .sort((a, b) => b.election.createdAt.getTime() - a.election.createdAt.getTime())
    .map(({ keySetAt, election }) => ({
      electionId: election.id,
      title: election.title,
      status: election.status,
      opensAt: election.opensAt,
      closesAt: election.closesAt,
      keySetAt,
      others: election.inspectors
        .filter((i) => i.personId !== personId)
        .map((i) => i.personName)
        .sort((a, b) => a.localeCompare(b, "fa")),
    }));
}

export interface InspectorElectionView {
  id: string;
  title: string;
  status: ElectionStatus;
  opensAt: Date;
  closesAt: Date;
  me: { inspectorId: string; personName: string; keySetAt: Date | null };
  inspectors: { id: string; personName: string; keySetAt: Date | null; isMe: boolean }[];
}

/** One election as its inspector sees it before ELEC-14: the window, and
 *  every inspector's key status (never the keys). `inspectorId` comes from
 *  inspectorAction. */
export async function getInspectorElection(
  electionId: string,
  inspectorId: string
): Promise<InspectorElectionView> {
  const election = await db.election.findUnique({
    where: { id: electionId },
    select: {
      id: true,
      title: true,
      status: true,
      opensAt: true,
      closesAt: true,
      inspectors: {
        select: { id: true, personName: true, keySetAt: true },
        orderBy: { personName: "asc" },
      },
    },
  });
  if (!election) throw new Error(errorMSG.electionNotFound);
  const me = election.inspectors.find((i) => i.id === inspectorId);
  if (!me) throw new Error(errorMSG.notElectionInspector);
  const { inspectors, ...rest } = election;
  return {
    ...rest,
    me: { inspectorId: me.id, personName: me.personName, keySetAt: me.keySetAt },
    inspectors: inspectors.map((i) => ({ ...i, isMe: i.id === inspectorId })),
  };
}

//------------------------------------------------------------------------------
// Log tab (ELEC-12)

export const LOG_PAGE_SIZE = 50;

export interface LogRow {
  id: string;
  at: Date;
  event: string;
  actorId: string | null;
  actorName: string | null;
  /** The actor is an inspector of this election (otherwise an admin). */
  actorIsInspector: boolean;
  voterId: string | null;
  voterName: string | null;
  voterPlaques: number[];
  ip: string | null;
  country: string | null;
  city: string | null;
  /** "Android 13 · Chrome · SM-A525F", and the screen size when known. */
  device: string | null;
  userAgent: string | null;
  /** One line from the row's meta (lib/election/logEvents.ts). The meta
   *  itself never leaves the server: it can hold sealed evidence. */
  details: string;
}

export interface ElectionLogPage {
  rows: LogRow[];
  total: number;
  page: number;
  pageSize: number;
  /** For the filters: the events in this election's log, with counts, and
   *  everyone who acted in it. */
  events: { event: string; count: number }[];
  actors: { id: string; name: string; inspector: boolean }[];
}

const metaOf = (meta: Prisma.JsonValue): Record<string, unknown> =>
  meta && typeof meta === "object" && !Array.isArray(meta) ? (meta as Record<string, unknown>) : {};
const metaText = (meta: Record<string, unknown>, key: string): string | null =>
  typeof meta[key] === "string" && (meta[key] as string).trim() ? (meta[key] as string) : null;

/** One page of an election's log, newest first, filtered by event, actor
 *  (admin or inspector) and voter (one id, or a name or plaque). */
export async function listElectionLog(data: ElectionLogData): Promise<ElectionLogPage> {
  const input = parseOrThrow(electionLogSchema, data);
  const { electionId } = input;
  const election = await db.election.findUnique({ where: { id: electionId }, select: { id: true } });
  if (!election) throw new Error(errorMSG.electionNotFound);

  let voterIds: string[] | null = null;
  if (input.voter) {
    const word = normalizeForSearch(input.voter).trim();
    const plaque = /^\d+$/.test(word) && Number(word) <= 2_147_483_647 ? Number(word) : null;
    const arabic = word.replace(/ی/g, "ي").replace(/ک/g, "ك");
    const matches = await db.electionVoter.findMany({
      where: {
        electionId,
        OR: [
          { personName: { contains: word, mode: "insensitive" } },
          { personName: { contains: arabic, mode: "insensitive" } },
          ...(plaque !== null ? [{ plaques: { has: plaque } }] : []),
        ],
      },
      select: { id: true },
    });
    voterIds = matches.map((m) => m.id);
  }

  const where: Prisma.ElectionAccessLogWhereInput = {
    electionId,
    ...(input.event ? { event: input.event } : {}),
    ...(input.actorId ? { actorId: input.actorId } : {}),
    ...(input.voterId || voterIds
      ? {
          AND: [
            ...(input.voterId ? [{ voterId: input.voterId }] : []),
            ...(voterIds ? [{ voterId: { in: voterIds } }] : []),
          ],
        }
      : {}),
  };

  const [total, rows, events, actorRows, inspectors] = await Promise.all([
    db.electionAccessLog.count({ where }),
    db.electionAccessLog.findMany({
      where,
      orderBy: [{ at: "desc" }, { id: "desc" }],
      skip: (input.page - 1) * LOG_PAGE_SIZE,
      take: LOG_PAGE_SIZE,
    }),
    db.electionAccessLog.groupBy({
      by: ["event"],
      where: { electionId },
      _count: { _all: true },
    }),
    db.electionAccessLog.findMany({
      where: { electionId, actorId: { not: null } },
      distinct: ["actorId"],
      select: { actorId: true, meta: true },
      orderBy: { at: "desc" },
    }),
    db.electionInspector.findMany({ where: { electionId }, select: { personId: true } }),
  ]);

  const rowVoterIds = Array.from(
    new Set(rows.map((row) => row.voterId).filter((id): id is string => !!id))
  );
  const voters = rowVoterIds.length
    ? await db.electionVoter.findMany({
        where: { id: { in: rowVoterIds } },
        select: { id: true, personName: true, plaques: true },
      })
    : [];
  const voterBy = new Map(voters.map((v) => [v.id, v]));
  const inspectorIds = new Set(inspectors.map((i) => i.personId));

  return {
    rows: rows.map((row) => {
      const meta = metaOf(row.meta);
      const voter = row.voterId ? voterBy.get(row.voterId) : undefined;
      const device = [metaText(meta, "device"), metaText(meta, "screen")]
        .filter(Boolean)
        .join(" · ");
      return {
        id: row.id,
        at: row.at,
        event: row.event,
        actorId: row.actorId,
        actorName: metaText(meta, "actorName"),
        actorIsInspector: !!row.actorId && inspectorIds.has(row.actorId),
        voterId: row.voterId,
        // A row about a voter names them in meta too (personName); other rows'
        // personName is someone else (an inspector, a candidate).
        voterName: row.voterId ? voter?.personName ?? metaText(meta, "personName") : null,
        voterPlaques: voter?.plaques ?? [],
        ip: row.ip,
        country: row.country,
        city: row.city,
        device: device || null,
        userAgent: row.userAgent,
        details: describeLogMeta(row.event, meta),
      };
    }),
    total,
    page: input.page,
    pageSize: LOG_PAGE_SIZE,
    events: events
      .map((e) => ({ event: e.event, count: e._count._all }))
      .sort((a, b) => b.count - a.count || a.event.localeCompare(b.event)),
    actors: actorRows
      .filter((a): a is typeof a & { actorId: string } => !!a.actorId)
      .map((a) => ({
        id: a.actorId,
        name: metaText(metaOf(a.meta), "actorName") ?? a.actorId,
        inspector: inspectorIds.has(a.actorId),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "fa")),
  };
}
