// Candidates (ELEC-03). An owner of an active STORE or OFFICE unit stands
// themself, or puts forward a representative (نماینده) with a mandate letter
// whose details are typed in; the paper stays in the office. Everything here
// is locked once the election opens, except withdrawing, which only makes
// sense while it is open.

import { db } from "@/lib/db";
import { ElectionCandidate, Prisma } from "@prisma/client";
import {
  AddCandidateData,
  addCandidateSchema,
  candidateIdSchema,
  representativeMandateSchema,
  ReorderData,
  reorderSchema,
  UpdateCandidateData,
  updateCandidateSchema,
  WithdrawCandidateData,
  withdrawCandidateSchema,
} from "@/schema/electionSchema";
import { SafePerson } from "@/schema/personSchema";
import { parseOrThrow } from "@/server/validation";
import { hashPassword } from "@/utils/hashPassword";
import { errorMSG, successMSG } from "@/utils/messages";
import { serializeMandate } from "@/lib/election/mandate";
import { logAdminEvent } from "./audit";
import { assertSameIds, findDraftRace, findElectionOrThrow } from "./elections";
import { withDraftElection } from "./locks";
import { byBallotOrder } from "./queries";
import { VOTING_UNIT_TYPES } from "./roll";

type Actor = Pick<SafePerson, "id" | "firstName" | "lastName">;
type Client = Prisma.TransactionClient | typeof db;

const votingUnits = { isActive: true, type: { in: [...VOTING_UNIT_TYPES] } };

//------------------------------------------------------------------------------
// Order: alphabetical by surname unless an admin reorders. The order is shown
// to voters as it is, so the default has to be neutral.

/** Ids sorted by `key` (surname first), Persian collation. */
export function alphabeticalIds(rows: { id: string; key: string }[]): string[] {
  return [...rows]
    .sort((a, b) => a.key.localeCompare(b.key, "fa") || a.id.localeCompare(b.id))
    .map((row) => row.id);
}

/** "lastName firstName" of each candidate's person, falling back to the
 *  stored name for someone no longer on file. */
async function surnameKeys(
  client: Client,
  rows: Pick<ElectionCandidate, "id" | "personId" | "personName">[]
): Promise<{ id: string; key: string }[]> {
  const persons = await client.person.findMany({
    where: { id: { in: rows.map((row) => row.personId) } },
    select: { id: true, firstName: true, lastName: true },
  });
  const keyBy = new Map(persons.map((p) => [p.id, `${p.lastName} ${p.firstName}`]));
  return rows.map((row) => ({ id: row.id, key: keyBy.get(row.personId) ?? row.personName }));
}

function renumber(client: Client, ids: string[]) {
  return ids.map((id, index) =>
    client.electionCandidate.update({ where: { id }, data: { sortOrder: index + 1 } })
  );
}

//------------------------------------------------------------------------------
// Add, edit, delete, reorder: only while DRAFT

/** Refuses when the owner or the person standing inspects this election. */
async function assertNotInspector(
  client: Client,
  electionId: string,
  ownerId: string,
  personId: string
) {
  const inspectors = await client.electionInspector.findMany({
    where: { electionId, personId: { in: [ownerId, personId] } },
    select: { personId: true },
  });
  if (inspectors.some((i) => i.personId === personId)) {
    throw new Error(errorMSG.candidateIsInspector);
  }
  if (inspectors.length > 0) {
    throw new Error(errorMSG.candidateOwnerIsInspector);
  }
}

export async function addCandidate(
  data: AddCandidateData,
  actor: Actor
): Promise<{ id: string; message: string }> {
  const input = parseOrThrow(addCandidateSchema, data);
  const race = await findDraftRace(input.raceId);
  const electionId = race.electionId;
  const isRepresentative = input.kind === "REPRESENTATIVE";

  // The owner and their voting units, as the card and the roll will show them.
  const units = await db.shop.findMany({
    where: { ...votingUnits, ownerId: input.ownerId },
    select: { plaque: true, ownerName: true },
    orderBy: { plaque: "asc" },
  });
  if (units.length === 0) throw new Error(errorMSG.candidateOwnerNotVoter);
  const ownerName = units[0].ownerName;
  const plaques = units.map((unit) => unit.plaque);

  if (
    await db.electionCandidate.findUnique({
      where: { raceId_ownerId: { raceId: race.id, ownerId: input.ownerId } },
      select: { id: true },
    })
  ) {
    throw new Error(errorMSG.candidateDuplicateOwner);
  }

  // Who stands: the owner, an existing person, or a new one made here.
  let person: { id: string | null; firstName: string; lastName: string; name: string };
  let newPerson: Prisma.PersonCreateInput | null = null;
  if (!isRepresentative) {
    person = { id: input.ownerId, firstName: "", lastName: "", name: ownerName };
  } else if (input.representativeId) {
    if (input.representativeId === input.ownerId) {
      throw new Error(errorMSG.representativeIsOwner);
    }
    const found = await db.person.findUnique({
      where: { id: input.representativeId },
      select: { id: true, firstName: true, lastName: true },
    });
    if (!found) throw new Error(errorMSG.personNotFound);
    person = { ...found, name: `${found.firstName} ${found.lastName}` };
  } else {
    const rep = input.newRepresentative!;
    if (await db.person.findUnique({ where: { IdNumber: rep.IdNumber }, select: { id: true } })) {
      throw new Error(errorMSG.representativeIdExists);
    }
    const phoneOne = rep.phoneOne.startsWith("0") ? rep.phoneOne : `0${rep.phoneOne}`;
    // Like every imported person: the phone number is the first password.
    // That also keeps them out of inspector duty until they change it.
    newPerson = {
      IdNumber: rep.IdNumber,
      firstName: rep.firstName,
      lastName: rep.lastName,
      phoneOne,
      password: await hashPassword(phoneOne),
      role: "USER",
    };
    person = {
      id: null,
      firstName: rep.firstName,
      lastName: rep.lastName,
      name: `${rep.firstName} ${rep.lastName}`,
    };
  }

  if (person.id) {
    await assertNotInspector(db, electionId, input.ownerId, person.id);
    const inRace = await db.electionCandidate.findFirst({
      where: { raceId: race.id, personId: person.id },
      select: { id: true },
    });
    if (inRace) throw new Error(errorMSG.candidatePersonInRace);
    if (isRepresentative) {
      // One representative, one owner (docs/election/README.md, defaults).
      const other = await db.electionCandidate.findFirst({
        where: {
          race: { electionId },
          personId: person.id,
          isRepresentative: true,
          ownerId: { not: input.ownerId },
        },
        select: { id: true },
      });
      if (other) throw new Error(errorMSG.representativeTaken);
    }
  } else {
    await assertNotInspector(db, electionId, input.ownerId, "");
  }

  const mandateInfo = isRepresentative
    ? serializeMandate({
        date: input.mandate!.date,
        signer: input.mandate!.signer,
        number: input.mandate!.number || undefined,
        archived: true,
      })
    : null;

  const candidate = await withDraftElection(electionId, async (tx) => {
    // Again under the lock: an inspector added meanwhile is seen here, and
    // addInspector checks for candidates under the same lock.
    await assertNotInspector(tx, electionId, input.ownerId, person.id ?? "");
    const personId = person.id ?? (await tx.person.create({ data: newPerson! })).id;

    const current = await tx.electionCandidate.findMany({
      where: { raceId: race.id },
      select: { id: true, personId: true, personName: true, sortOrder: true },
    });
    const keys = await surnameKeys(tx, current);
    const shown = byBallotOrder(current).map((c) => c.id);
    const wasAlphabetical = shown.join() === alphabeticalIds(keys).join();

    const created = await tx.electionCandidate.create({
      data: {
        raceId: race.id,
        ownerId: input.ownerId,
        ownerName,
        personId,
        personName: person.name,
        isRepresentative,
        plaques,
        mandateInfo,
        bio: input.bio || null,
        statement: input.statement || null,
        sortOrder: current.reduce((max, c) => Math.max(max, c.sortOrder), 0) + 1,
      },
    });

    // Still in the default order: keep it alphabetical with the newcomer.
    // After a manual reorder the newcomer goes last instead.
    if (wasAlphabetical) {
      const newKey = person.lastName
        ? `${person.lastName} ${person.firstName}`
        : (await surnameKeys(tx, [created]))[0].key;
      for (const update of renumber(
        tx,
        alphabeticalIds([...keys, { id: created.id, key: newKey }])
      )) {
        await update;
      }
    }

    await logAdminEvent(tx, {
      electionId,
      event: "CANDIDATE_ADDED",
      actor,
      meta: {
        candidateId: created.id,
        raceId: race.id,
        ownerName,
        personName: person.name,
        isRepresentative,
        newPerson: newPerson ? personId : undefined,
      },
    });
    return created;
  });

  return { id: candidate.id, message: successMSG.candidateAdded };
}

async function findDraftCandidate(id: string) {
  const candidate = await db.electionCandidate.findUnique({ where: { id } });
  if (!candidate) throw new Error(errorMSG.candidateNotFound);
  const race = await findDraftRace(candidate.raceId);
  return { candidate, race };
}

/** Bio, statement and, for a representative, the mandate letter's details.
 *  Changing who stands is a delete and a new add. */
export async function updateCandidate(
  data: UpdateCandidateData,
  actor: Actor
): Promise<{ message: string }> {
  const input = parseOrThrow(updateCandidateSchema, data);
  const { candidate, race } = await findDraftCandidate(input.id);

  let mandateInfo = candidate.mandateInfo;
  if (candidate.isRepresentative) {
    const { mandate } = parseOrThrow(representativeMandateSchema, { mandate: input.mandate });
    mandateInfo = serializeMandate({
      date: mandate!.date,
      signer: mandate!.signer,
      number: mandate!.number || undefined,
      archived: true,
    });
  }

  await withDraftElection(race.electionId, async (tx) => {
    await tx.electionCandidate.update({
      where: { id: candidate.id },
      data: { bio: input.bio || null, statement: input.statement || null, mandateInfo },
    });
    await logAdminEvent(tx, {
      electionId: race.electionId,
      event: "CANDIDATE_UPDATED",
      actor,
      meta: { candidateId: candidate.id, personName: candidate.personName },
    });
  });
  return { message: successMSG.candidateUpdated };
}

export async function deleteCandidate(
  data: { id: string },
  actor: Actor
): Promise<{ message: string }> {
  const input = parseOrThrow(candidateIdSchema, data);
  const { candidate, race } = await findDraftCandidate(input.id);

  // A draft has no ballots, so no BallotChoice points here.
  await withDraftElection(race.electionId, async (tx) => {
    await tx.electionCandidate.delete({ where: { id: candidate.id } });
    await logAdminEvent(tx, {
      electionId: race.electionId,
      event: "CANDIDATE_DELETED",
      actor,
      meta: {
        candidateId: candidate.id,
        raceId: race.id,
        personName: candidate.personName,
        ownerName: candidate.ownerName,
      },
    });
  });
  return { message: successMSG.candidateDeleted };
}

/** The race's candidates in their new order. */
export async function reorderCandidates(data: ReorderData): Promise<{ message: string }> {
  const input = parseOrThrow(reorderSchema, data);
  const race = await findDraftRace(input.parentId);
  await withDraftElection(race.electionId, async (tx) => {
    const current = await tx.electionCandidate.findMany({
      where: { raceId: race.id },
      select: { id: true },
    });
    assertSameIds(
      current.map((c) => c.id),
      input.ids
    );
    for (const update of renumber(tx, input.ids)) await update;
  });
  return { message: successMSG.orderSaved };
}

/** Back to the default: alphabetical by surname. */
export async function sortCandidatesAlphabetically(raceId: string): Promise<{ message: string }> {
  const race = await findDraftRace(raceId);
  await withDraftElection(race.electionId, async (tx) => {
    const current = await tx.electionCandidate.findMany({
      where: { raceId: race.id },
      select: { id: true, personId: true, personName: true },
    });
    if (current.length === 0) return;
    const order = alphabeticalIds(await surnameKeys(tx, current));
    for (const update of renumber(tx, order)) await update;
  });
  return { message: successMSG.orderSaved };
}

//------------------------------------------------------------------------------
// Withdraw: only while OPEN

/** The candidate stays on the ballot, greyed out with «انصراف داده»; voters
 *  can no longer choose them and the count leaves them out (ELEC-07, 09).
 *  Not reversible. */
export async function withdrawCandidate(
  data: WithdrawCandidateData,
  actor: Actor
): Promise<{ message: string }> {
  const input = parseOrThrow(withdrawCandidateSchema, data);
  const candidate = await db.electionCandidate.findUnique({
    where: { id: input.id },
    include: { race: { select: { electionId: true } } },
  });
  if (!candidate) throw new Error(errorMSG.candidateNotFound);
  const election = await findElectionOrThrow(candidate.race.electionId);
  if (election.status !== "OPEN") throw new Error(errorMSG.withdrawOnlyOpen);
  if (candidate.withdrawn) throw new Error(errorMSG.candidateAlreadyWithdrawn);

  await db.$transaction(async (tx) => {
    const { count } = await tx.electionCandidate.updateMany({
      where: { id: candidate.id, withdrawn: false },
      data: { withdrawn: true, withdrawnAt: new Date() },
    });
    if (count !== 1) throw new Error(errorMSG.candidateAlreadyWithdrawn);
    await logAdminEvent(tx, {
      electionId: election.id,
      event: "CANDIDATE_WITHDRAWN",
      actor,
      meta: {
        candidateId: candidate.id,
        raceId: candidate.raceId,
        personName: candidate.personName,
        reason: input.reason,
      },
    });
  });
  return { message: successMSG.candidateWithdrawn };
}
