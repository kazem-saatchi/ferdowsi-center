'use server'

import { findSessionPerson, type AuthResult } from "@/server/auth/verify";
import { cookies } from "next/headers";
import { errorMSG } from "./messages";

export type { AuthResult };

/** The signed-in person, from the session cookie. Every action and the
 *  signed-in layouts run this. */
export async function verifyToken(): Promise<AuthResult> {
  // Outside the try: while building, Next stops a page here to mark it as
  // rendered per request, and catching that would log it as a failed check.
  const token = (await cookies()).get("token")?.value;

  try {
    return await findSessionPerson(token);
  } catch (error) {
    // Usually the database's connect timeout. Not a refusal: the person may
    // well be signed in, so callers say "try again" rather than "sign in".
    // The raw error is for the log; this result reaches the browser.
    console.error("Session check failed:", error);
    return {
      success: false,
      message: errorMSG.authUnavailable,
      unavailable: true,
    };
  }
}
