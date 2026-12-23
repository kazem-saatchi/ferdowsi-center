// Adding, changing and deleting people. Called by the actions in
// app/api/actions/person, which add the session and role check.

import { db } from "@/lib/db";
import {
  AddPersonData,
  addPersonSchema,
  SafePerson,
  UpdatePersonData,
  UpdatePersonRoleData,
  updatePersonRoleSchema,
  updatePersonSchema,
} from "@/schema/personSchema";
import { parseOrThrow } from "@/lib/validation";
import { hashPassword } from "@/utils/hashPassword";
import { errorMSG, successMSG } from "@/utils/messages";
import { PrismaClient } from "@prisma/client";

/**
 * Refuses a change that would take `person` out of the active admins when
 * nobody else is in them. Only an active ADMIN can change data, so losing the
 * last one leaves nobody able to change anything — or to put it right —
 * without going to the database directly.
 */
async function assertNotLastAdmin(person: {
  id: string;
  role: string;
  isActive: boolean;
}) {
  if (person.role !== "ADMIN" || !person.isActive) {
    return;
  }
  const otherAdmins = await db.person.count({
    where: { role: "ADMIN", isActive: true, id: { not: person.id } },
  });
  if (otherAdmins === 0) {
    throw new Error(errorMSG.lastAdmin);
  }
}

//------------------------------------------------------------------------------

export async function createPerson(
  data: AddPersonData
): Promise<{ id: string; message: string }> {
  const input = parseOrThrow(addPersonSchema, data);

  const existingPerson = await db.person.findUnique({
    where: { IdNumber: input.IdNumber },
  });
  if (existingPerson) {
    throw new Error(errorMSG.duplicateId);
  }

  const hashedPassword = await hashPassword(input.password);

  const newPerson = await db.person.create({
    data: {
      IdNumber: input.IdNumber,
      firstName: input.firstName,
      lastName: input.lastName,
      phoneOne: input.phoneOne,
      phoneTwo: input.phoneTwo,
      password: hashedPassword,
    },
  });

  return { message: successMSG.personAdded, id: newPerson.id };
}

//------------------------------------------------------------------------------

export interface AddPersonsFromFileResponse {
  message: string;
  count: number;
  /** National IDs already on file, so the caller can show what was left out.
   *  The rows themselves stay on the server: they carry the bcrypt hash. */
  skippedIdNumbers: string[];
}

/** People from a spreadsheet, each with their first phone number as password.
 *  National IDs already on file are skipped. */
export async function createPersonsFromFile(
  personsArray: AddPersonData[]
): Promise<AddPersonsFromFileResponse> {
  const prisma = new PrismaClient();

  const persons: AddPersonData[] = [];
  for (const row of personsArray) {
    const updatedRow = {
      phoneOne: row.phoneOne.toString(),
      phoneTwo: row.phoneTwo ? row.phoneTwo.toString() : null,
      IdNumber: row.IdNumber.toString(),
      firstName: row.firstName,
      lastName: row.lastName,
      password: row.phoneOne.toString(),
    };
    const validation = addPersonSchema.safeParse(updatedRow);
    if (!validation.success) {
      throw new Error(
        `Validation error: ${validation.error.issues
          .map((e) => e.message)
          .join(", ")}`
      );
    }

    const hashedPassword = await hashPassword(validation.data.password);

    persons.push({
      IdNumber: validation.data.IdNumber,
      firstName: validation.data.firstName,
      lastName: validation.data.lastName,
      phoneOne: validation.data.phoneOne,
      phoneTwo: validation.data.phoneTwo,
      password: hashedPassword,
    });
  }

  return await prisma.$transaction(async (tx) => {
    let insertedCount = 0;
    const skippedIdNumbers: string[] = [];

    for (const person of persons) {
      const existingPerson = await tx.person.findUnique({
        where: { IdNumber: person.IdNumber },
        select: { id: true },
      });

      if (existingPerson) {
        skippedIdNumbers.push(person.IdNumber);
        continue;
      }

      await tx.person.create({ data: person });
      insertedCount += 1;
    }

    return {
      message: "اشخاص جدید ثبت شدند.",
      count: insertedCount,
      skippedIdNumbers,
    };
  });
}

//------------------------------------------------------------------------------

export interface UpdatePersonResponse {
  lastName: string;
  /** The person's national ID (IdNumber), not their row id. */
  personId: string;
  message: string;
  /** How many denormalized name copies were rewritten by the rename cascade.
   *  Zero when the name did not change. */
  renamedRows: number;
}

export async function updatePerson(
  data: UpdatePersonData
): Promise<UpdatePersonResponse> {
  const input = parseOrThrow(updatePersonSchema, data);

  const current = await db.person.findUnique({
    where: { id: input.id },
    select: { id: true, firstName: true, lastName: true, role: true, isActive: true },
  });

  if (!current) {
    throw new Error(errorMSG.personNotFound);
  }

  if (!input.isActive) {
    await assertNotLastAdmin(current);
  }

  // National IDs are unique; a clash used to surface as a raw database error.
  const idHolder = await db.person.findFirst({
    where: { IdNumber: input.IdNumber, id: { not: input.id } },
    select: { id: true },
  });
  if (idHolder) {
    throw new Error(errorMSG.duplicateId);
  }

  const nameChanged =
    current.firstName !== input.firstName ||
    current.lastName !== input.lastName;

  const fullName = `${input.firstName} ${input.lastName}`;

  // Shop.ownerName / Shop.renterName / ShopHistory.personName /
  // Charge.personName / Payment.personName are denormalized copies of the
  // person's name, written once when the row is created. A rename has to be
  // pushed into all of them in the same transaction, otherwise every report
  // that reads those columns (shop-balance-detail, history lists, charge and
  // payment tables) keeps showing the old name forever.
  const [updatedPerson, ...cascade] = await db.$transaction([
    db.person.update({
      where: { id: input.id },
      data: {
        IdNumber: input.IdNumber,
        firstName: input.firstName,
        lastName: input.lastName,
        phoneOne: input.phoneOne,
        phoneTwo: input.phoneTwo,
        isActive: input.isActive,
      },
    }),
    ...(nameChanged
      ? [
          db.shop.updateMany({
            where: { ownerId: input.id },
            data: { ownerName: fullName },
          }),
          db.shop.updateMany({
            where: { renterId: input.id },
            data: { renterName: fullName },
          }),
          db.shopHistory.updateMany({
            where: { personId: input.id },
            data: { personName: fullName },
          }),
          db.charge.updateMany({
            where: { personId: input.id },
            data: { personName: fullName },
          }),
          db.payment.updateMany({
            where: { personId: input.id },
            data: { personName: fullName },
          }),
        ]
      : []),
  ]);

  const renamedRows = cascade.reduce(
    (total, result) => total + (result as { count: number }).count,
    0
  );

  return {
    personId: updatedPerson.IdNumber,
    message: successMSG.personUpdated,
    lastName: updatedPerson.lastName,
    renamedRows,
  };
}

export async function updatePersonRole(
  data: UpdatePersonRoleData
): Promise<{ lastName: string; message: string }> {
  const input = parseOrThrow(updatePersonRoleSchema, data);

  const person = await db.person.findUnique({
    where: { id: input.userId },
    select: { id: true, role: true, isActive: true },
  });
  if (!person) {
    throw new Error(errorMSG.personNotFound);
  }

  if (input.role !== "ADMIN") {
    await assertNotLastAdmin(person);
  }

  const updatedPerson = await db.person.update({
    where: { id: input.userId },
    data: { role: input.role },
  });

  return { message: successMSG.personUpdated, lastName: updatedPerson.lastName };
}

export interface DeletePersonResponse {
  /** False when the person has records: nothing was changed, and `message`
   *  says why. The caller can offer `deactivatePerson` instead. */
  deleted: boolean;
  message: string;
}

/**
 * Deletes a person who has no records. Units, history, charges and payments all
 * point at the person, so deleting one who has any failed on the database's
 * foreign keys with a raw error; `deactivatePerson` keeps the records and locks
 * the person out. An admin cannot delete themself.
 *
 * Election rows carry no foreign key to the person, so the database would let
 * the delete through and leave, say, an election without its inspector's
 * account, or a log entry without its actor. They are checked here instead.
 */
export async function deletePerson(
  id: string,
  actor: SafePerson
): Promise<DeletePersonResponse> {
  if (id === actor.id) {
    throw new Error(errorMSG.cannotDeleteSelf);
  }

  const person = await db.person.findUnique({
    where: { id },
    select: {
      id: true,
      role: true,
      isActive: true,
      _count: {
        select: {
          ownedShops: true,
          rentedShops: true,
          histories: true,
          charges: true,
          payments: true,
        },
      },
    },
  });

  if (!person) {
    throw new Error(errorMSG.userNotFound);
  }

  if (Object.values(person._count).some((count) => count > 0)) {
    return { deleted: false, message: errorMSG.personHasRecords };
  }

  const electionRows = await Promise.all([
    db.electionInspector.count({ where: { personId: id } }),
    db.electionCandidate.count({ where: { OR: [{ personId: id }, { ownerId: id }] } }),
    db.electionVoter.count({ where: { OR: [{ personId: id }, { proxyPersonId: id }] } }),
    db.election.count({ where: { OR: [{ createdBy: id }, { openedBy: id }, { closedBy: id }] } }),
    db.electionAccessLog.count({ where: { actorId: id } }),
  ]);
  if (electionRows.some((count) => count > 0)) {
    return { deleted: false, message: errorMSG.personInElection };
  }

  await assertNotLastAdmin(person);

  // Sessions carry no foreign key, so they would outlive the person.
  await db.$transaction([
    db.session.deleteMany({ where: { personId: id } }),
    db.person.delete({ where: { id } }),
  ]);

  return { deleted: true, message: successMSG.personDeleted };
}

/**
 * Deactivates a person: their records stay, they can no longer sign in, and
 * the person searches and pickers leave them out. The persons list still shows
 * them under its "inactive" filter, where they can be made active again.
 */
export async function deactivatePerson(
  id: string,
  actor: SafePerson
): Promise<{ message: string }> {
  if (id === actor.id) {
    throw new Error(errorMSG.cannotDeactivateSelf);
  }

  const person = await db.person.findUnique({
    where: { id },
    select: { id: true, role: true, isActive: true },
  });
  if (!person) {
    throw new Error(errorMSG.userNotFound);
  }

  await assertNotLastAdmin(person);

  await db.person.update({ where: { id }, data: { isActive: false } });

  return { message: successMSG.personDeactivated };
}
