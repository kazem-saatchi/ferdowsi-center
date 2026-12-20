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

export async function changePassword(
  data: UpdatePersonPasswordData,
  actor: SafePerson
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

  await db.person.update({
    where: { id: existingPerson.id },
    data: { password: hashedPassword },
  });

  return { message: successMSG.passwordUpdted };
}
