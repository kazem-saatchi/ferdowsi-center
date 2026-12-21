// Election inspectors (بازرس). Admins add and remove them on the Inspectors
// tab (ELEC-02); each inspector saves their own public key on their own page
// (ELEC-04, ELEC-14). `findInspector` is what `inspectorAction` checks.

import { db } from "@/lib/db";
import { ElectionInspector } from "@prisma/client";
import {
  AddInspectorData,
  addInspectorSchema,
  RemoveInspectorData,
  removeInspectorSchema,
  SetInspectorKeyData,
  setInspectorKeySchema,
} from "@/schema/electionSchema";
import { SafePerson } from "@/schema/personSchema";
import { parseOrThrow } from "@/server/validation";
import { isDefaultPassword } from "@/server/persons/password";
import { errorMSG, successMSG } from "@/utils/messages";
import { logAdminEvent } from "./audit";
import { assertDraft, findDraftElection, findElectionOrThrow } from "./elections";
import { publicKeyPoint } from "./seal";

type Actor = Pick<SafePerson, "id" | "firstName" | "lastName">;

/** The inspector row of `personId` in `electionId`, or null when that person
 *  does not inspect that election. Being an inspector does not depend on the
 *  person's role: inspectors are often plain owners (USER). */
export function findInspector(
  electionId: string,
  personId: string
): Promise<ElectionInspector | null> {
  return db.electionInspector.findUnique({
    where: { electionId_personId: { electionId, personId } },
  });
}

/** Refuses a person who stands in this election, in any race, either as the
 *  candidate (owner or representative) or as the owner who put a
 *  representative forward: an inspector judges the votes, so must have no
 *  stake in them. */
export async function assertNotCandidate(electionId: string, personId: string) {
  const stake = await db.electionCandidate.findFirst({
    where: {
      race: { electionId },
      OR: [{ personId }, { ownerId: personId }],
    },
    select: { personId: true, ownerId: true },
  });
  if (!stake) return;
  throw new Error(
    stake.personId === personId
      ? errorMSG.inspectorIsCandidate
      : errorMSG.inspectorIsNominator
  );
}

export async function addInspector(
  data: AddInspectorData,
  actor: Actor
): Promise<{ message: string }> {
  const input = parseOrThrow(addInspectorSchema, data);
  // After opening every vote is sealed to the inspectors of that moment.
  await findDraftElection(input.electionId);

  const person = await db.person.findUnique({
    where: { id: input.personId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      phoneOne: true,
      password: true,
      isActive: true,
    },
  });
  if (!person) throw new Error(errorMSG.personNotFound);
  if (!person.isActive) throw new Error(errorMSG.inspectorInactive);

  if (await findInspector(input.electionId, person.id)) {
    throw new Error(errorMSG.inspectorAlready);
  }
  await assertNotCandidate(input.electionId, person.id);
  // Anyone who knows their phone number could sign in as them and use the
  // inspector page.
  if (await isDefaultPassword(person)) {
    throw new Error(errorMSG.inspectorDefaultPassword);
  }

  const personName = `${person.firstName} ${person.lastName}`;
  await db.$transaction([
    db.electionInspector.create({
      data: {
        electionId: input.electionId,
        personId: person.id,
        personName,
        addedBy: actor.id,
      },
    }),
    logAdminEvent(db, {
      electionId: input.electionId,
      event: "INSPECTOR_ADDED",
      actor,
      meta: { personId: person.id, personName },
    }),
  ]);
  return { message: successMSG.inspectorAdded };
}

export async function removeInspector(
  data: RemoveInspectorData,
  actor: Actor
): Promise<{ message: string }> {
  const input = parseOrThrow(removeInspectorSchema, data);
  const inspector = await db.electionInspector.findUnique({
    where: { id: input.inspectorId },
  });
  if (!inspector) throw new Error(errorMSG.inspectorNotFound);
  assertDraft(await findElectionOrThrow(inspector.electionId));

  await db.$transaction([
    db.electionInspector.delete({ where: { id: inspector.id } }),
    logAdminEvent(db, {
      electionId: inspector.electionId,
      event: "INSPECTOR_REMOVED",
      actor,
      meta: { personId: inspector.personId, personName: inspector.personName },
    }),
  ]);
  return { message: successMSG.inspectorRemoved };
}

//------------------------------------------------------------------------------
// The inspector's own key (ELEC-04), from their page in the owner portal

/** The public JWK reduced to the four members sealing needs, in a fixed
 *  order. Refuses a JWK with a private part before anything else, with its
 *  own message: the private half must never reach the server, even by
 *  mistake, so nothing of it is stored or logged. */
export function canonicalPublicKey(jwk: string): string {
  let key: Record<string, unknown>;
  try {
    key = JSON.parse(jwk);
  } catch {
    throw new Error(errorMSG.invalidInspectorKey);
  }
  if (key && typeof key === "object" && "d" in key) {
    throw new Error(errorMSG.inspectorKeyHasPrivate);
  }
  publicKeyPoint(jwk); // P-256, x and y of 32 bytes; throws otherwise
  return JSON.stringify({ kty: key.kty, crv: key.crv, x: key.x, y: key.y });
}

/** Saves the inspector's public key, made in their own browser. Only while
 *  the election is a DRAFT: after opening, every vote is sealed to the keys
 *  of that moment. A new key replaces the old one, whose private half then
 *  opens nothing sealed later. `inspector` comes from inspectorAction, i.e.
 *  from the session, never from the browser. */
export async function setInspectorKey(
  data: SetInspectorKeyData,
  inspector: ElectionInspector,
  actor: Actor,
  now: Date = new Date()
): Promise<{ message: string; keySetAt: Date }> {
  const input = parseOrThrow(setInspectorKeySchema, data);
  if (input.electionId !== inspector.electionId) {
    throw new Error(errorMSG.notElectionInspector);
  }
  const publicKey = canonicalPublicKey(input.publicKeyJwk);
  const election = await findElectionOrThrow(inspector.electionId);
  if (election.status !== "DRAFT") throw new Error(errorMSG.inspectorKeyOnlyDraft);

  await db.$transaction(async (tx) => {
    // The DRAFT condition again, in the write: an election opened since the
    // read above keeps the key it was opened with.
    const { count } = await tx.electionInspector.updateMany({
      where: { id: inspector.id, election: { status: "DRAFT" } },
      data: { publicKey, keySetAt: now },
    });
    if (count !== 1) throw new Error(errorMSG.inspectorKeyOnlyDraft);
    await logAdminEvent(tx, {
      electionId: inspector.electionId,
      event: "INSPECTOR_KEY_SET",
      actor,
      meta: {
        inspectorId: inspector.id,
        replaced: inspector.publicKey !== null,
      },
    });
  });
  return { message: successMSG.inspectorKeySet, keySetAt: now };
}
