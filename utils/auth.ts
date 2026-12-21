'use server'

import { findSessionPerson, type AuthResult } from "@/server/auth/verify";
import { cookies } from "next/headers";
import { errorMSG } from "./messages";

export type { AuthResult };

/** The signed-in person, from the session cookie. Every action and the
 *  signed-in layouts run this. */
export async function verifyToken(): Promise<AuthResult> {
  try {
    return await findSessionPerson(cookies().get("token")?.value);
  } catch (error) {
    if (error instanceof Error) {
      return { success: false, message: error.message };
    } else {
      return { success: false, message: errorMSG.unknownError };
    }
  }
}
