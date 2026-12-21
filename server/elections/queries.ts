// Election reads for the admin pages (ELEC-02, ELEC-03). Kept apart from the
// modules that write, like the other domains' queries.ts, so the read actions
// stay plain reads. Every one of them is ADMIN only (electionAdminReadAction).

import { db } from "@/lib/db";
import { ElectionStatus } from "@prisma/client";
import { errorMSG } from "@/utils/messages";
import { previewRollWeights, RollSummary } from "./roll";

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

export async function listElections(): Promise<ElectionListRow[]> {
  const elections = await db.election.findMany({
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
      where: { electionId: { in: ids }, votedAt: { not: null }, annulledAt: null },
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
