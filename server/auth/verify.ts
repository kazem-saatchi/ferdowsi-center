// Checking a session. Reads only: the actions that only read are not allowed
// to import a module that writes (see __tests__/auth/actionPermissions), and
// every one of them runs this check.

import { db } from "@/lib/db";
import { SafePerson } from "@/schema/personSchema";
import { errorMSG, successMSG } from "@/utils/messages";

export interface AuthResult {
  success: boolean;
  message: string;
  person?: SafePerson;
  /** The check itself failed (the database did not answer), so whether the
   *  person is signed in is unknown: not the same as being signed out. */
  unavailable?: boolean;
}

/** The signed-in person behind a session token, if the session is live and
 *  the person still active. */
export async function findSessionPerson(
  token: string | undefined
): Promise<AuthResult> {
  if (!token) {
    return { success: false, message: errorMSG.unauthorized };
  }

  const session = await db.session.findUnique({ where: { id: token } });

  if (!session) {
    return { success: false, message: errorMSG.unauthorized };
  }

  if (session.expireAt.getTime() - new Date().getTime() <= 0) {
    return { success: false, message: errorMSG.sessionExpired };
  }

  // This result is serialized to the browser: `personQuery` calls verifyToken
  // as an RPC from a client component on every page load.
  const person = await db.person.findUnique({
    where: { id: session.personId },
    omit: { password: true },
  });

  if (!person) {
    return { success: false, message: errorMSG.userNotFound };
  }

  // Deactivating a person locks them out at once, sessions already open
  // included.
  if (!person.isActive) {
    return { success: false, message: errorMSG.accountInactive };
  }

  return { success: true, message: successMSG.userVerified, person };
}
