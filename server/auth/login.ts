// Signing in: checking the national ID and password, and opening a session.
// The action in app/api/actions/auth sets the session cookie.

import { db } from "@/lib/db";
import { comparePassword } from "@/utils/hashPassword";
import { labels } from "@/utils/label";
import { errorMSG } from "@/utils/messages";
import { Role } from "@prisma/client";
import { deleteExpiredSessions } from "./session";

export interface LoginData {
  IdNumber: string;
  password: string;
}

/** How long a session and its cookie last, in seconds. */
export const SESSION_SECONDS = 30 * 24 * 60 * 60; // 30 days

export type LoginResult =
  | { success: false; message: string }
  | { success: true; sessionId: string; role: Role };

export async function startSession(data: LoginData): Promise<LoginResult> {
  const user = await db.person.findUnique({
    where: { IdNumber: data.IdNumber },
  });

  if (!user) {
    return { success: false, message: labels.userNotFound };
  }

  const isPasswordValid = await comparePassword(data.password, user.password);

  if (!isPasswordValid) {
    return { success: false, message: labels.invalidPassword };
  }

  // Said only after the password matched, so it tells a guesser nothing.
  if (!user.isActive) {
    return { success: false, message: errorMSG.accountInactive };
  }

  // Expired sessions are useless but are otherwise never removed.
  await deleteExpiredSessions();

  const expireAt = Date.now() + SESSION_SECONDS * 1000;

  const session = await db.session.create({
    data: {
      idNumber: user.IdNumber,
      personId: user.id,
      expireAt: new Date(expireAt).toISOString(),
    },
  });

  return { success: true, sessionId: session.id, role: user.role };
}
