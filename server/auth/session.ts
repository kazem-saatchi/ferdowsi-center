// Ending sessions. A session is a row whose id is the cookie token; the token
// is valid exactly as long as the row exists and has not expired.

import { db } from "@/lib/db";

/** Ends the session behind `token`. Deleting the cookie alone leaves the row,
 *  and with it the token, valid until it expires. */
export function endSession(token: string) {
  return db.session.deleteMany({ where: { id: token } });
}

/** Removes sessions past their expiry. Nothing else ever deletes them. */
export function deleteExpiredSessions() {
  return db.session.deleteMany({ where: { expireAt: { lt: new Date() } } });
}
