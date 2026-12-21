// Changing a password: a user their own, or an admin anyone's. Called by the
// action in app/api/actions/user, which adds the session check; who may change
// whose password is decided here.

import { db } from "@/lib/db";
import {
  updatePersonPassword,
  UpdatePersonPasswordData,
} from "@/schema/personSchema";
import { SafePerson } from "@/schema/personSchema";
import { parseOrThrow } from "@/server/validation";
import { comparePassword, hashPassword } from "@/utils/hashPassword";
import { errorMSG, successMSG } from "@/utils/messages";

/** `currentSessionId` is the session the change is made from: someone changing
 *  their own password stays signed in there. */
export async function changePassword(
  data: UpdatePersonPasswordData,
  actor: SafePerson,
  currentSessionId?: string
): Promise<{ message: string }> {
  const input = parseOrThrow(updatePersonPassword, data);

  const existingPerson = await db.person.findUnique({
    where: { id: input.userId },
  });

  if (!existingPerson) {
    throw new Error(errorMSG.userNotFound);
  }

  const isPasswordValid = await comparePassword(
    input.currentPassword,
    existingPerson.password
  );

  // Only admins and the user can update the user password
  if (actor.role !== "ADMIN" && actor.id !== input.userId) {
    throw new Error(errorMSG.noPermission);
  }

  // Regular users must enter their current password correctly
  if (!isPasswordValid && actor.role !== "ADMIN") {
    throw new Error(errorMSG.invalidPassword);
  }

  const hashedPassword = await hashPassword(input.password);

  // A new password has to end the sessions the old one opened, or a leaked
  // password stays usable on every device already signed in with it. Someone
  // changing their own keeps the session they are using; an admin reset
  // signs the person out everywhere.
  const keepSession =
    actor.id === existingPerson.id && currentSessionId
      ? { NOT: { id: currentSessionId } }
      : {};

  await db.$transaction([
    db.person.update({
      where: { id: existingPerson.id },
      data: { password: hashedPassword },
    }),
    db.session.deleteMany({
      where: { personId: existingPerson.id, ...keepSession },
    }),
  ]);

  return { message: successMSG.passwordUpdted };
}

/** Whether `person` still signs in with the import default: their first
 *  phone number (server/persons/edit.ts, createPersonsFromFile). Anyone who
 *  knows the number can sign in as them, so such an account must not hold a
 *  role that matters, such as an election inspector. */
export function isDefaultPassword(person: {
  phoneOne: string;
  password: string;
}): Promise<boolean> {
  return comparePassword(person.phoneOne, person.password);
}
