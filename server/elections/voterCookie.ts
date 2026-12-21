// The voting cookie. Opening /v/<token> sets it and redirects to /v, so the
// token leaves the address bar (ELEC-07); from then on the voter is known by
// this cookie alone, never by an argument to an action.
//
// It holds the voter id, the token version, an expiry and a random session
// id, signed with an HMAC key derived from ELECTION_TOKEN_KEY. The version
// makes a reissued link end every cookie the old one opened. The expiry is
// inside the signed value because a cookie's max-age is only a request to the
// browser. The session id ties the identity step to the browser session that
// filled it in (voting.ts), so a session opened from a copied link cannot vote
// on the evidence the owner entered in theirs.

import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { electionKey, KEY_PURPOSE } from "./keys";

export const VOTER_COOKIE = "election_voter";
export const VOTER_COOKIE_MAX_AGE_SECONDS = 30 * 60;

/** For `cookies().set(VOTER_COOKIE, value, voterCookieOptions)`.
 *
 *  `lax`, not `strict`: the link is opened from WhatsApp or an SMS, a
 *  cross-site navigation, and browsers do not send a `strict` cookie on the
 *  redirect that follows it, so /v would never see the cookie just set. `lax`
 *  is still not sent on cross-site POSTs, and Next checks the Origin of every
 *  server action besides. */
export const voterCookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: VOTER_COOKIE_MAX_AGE_SECONDS,
} as const;

export interface VoterCookie {
  voterId: string;
  tokenVersion: number;
}

function sign(payload: string): Buffer {
  return createHmac("sha256", electionKey(KEY_PURPOSE.voterCookie))
    .update(payload, "utf8")
    .digest();
}

/** A voting session id: 16 random bytes, 22 base64url characters. */
const SESSION_SHAPE = /^[A-Za-z0-9_-]{22}$/;

export function newVoterSessionId(): string {
  return randomBytes(16).toString("base64url");
}

/** `<voterId>.<tokenVersion>.<expires, unix seconds>.<sessionId>.<signature>`.
 *  Every call starts a new session, with a new random session id, unless a
 *  test passes one. */
export function signVoterCookie(
  { voterId, tokenVersion }: VoterCookie,
  now: Date = new Date(),
  sessionId: string = newVoterSessionId()
): string {
  if (
    !voterId ||
    voterId.includes(".") ||
    !Number.isInteger(tokenVersion) ||
    !SESSION_SHAPE.test(sessionId)
  ) {
    throw new Error("Invalid voter cookie contents.");
  }
  const expires =
    Math.floor(now.getTime() / 1000) + VOTER_COOKIE_MAX_AGE_SECONDS;
  const payload = `${voterId}.${tokenVersion}.${expires}.${sessionId}`;
  return `${payload}.${sign(payload).toString("base64url")}`;
}

/** The voter in a cookie value, or null if it is missing, altered, signed
 *  with another key, or expired. */
export function verifyVoterCookie(
  value: string | undefined | null,
  now: Date = new Date()
): VoterCookie | null {
  const session = readVoterCookie(value, now);
  return session ? { voterId: session.voterId, tokenVersion: session.tokenVersion } : null;
}

export interface VoterSession extends VoterCookie {
  /** When the link was opened and the cookie set: the voting session
   *  starts here. The identity step must be filled in again in every session
   *  (ELEC-07), so a later holder of the link cannot vote on the evidence the
   *  owner entered earlier. */
  startedAt: Date;
  /** Random, made when the link was opened. The identity step stores it
   *  next to the evidence, and only this session may vote on that
   *  evidence. */
  sessionId: string;
}

/** Like verifyVoterCookie, with the moment the session started and its id.
 *  A cookie of the older format, without a session id, is refused like an
 *  expired one: the voter opens the link again and gets a new session. */
export function readVoterCookie(
  value: string | undefined | null,
  now: Date = new Date()
): VoterSession | null {
  if (!value) return null;
  const parts = value.split(".");
  if (parts.length !== 5) return null;
  const [voterId, version, expires, sessionId, signature] = parts;

  const given = Buffer.from(signature, "base64url");
  const expected = sign(`${voterId}.${version}.${expires}.${sessionId}`);
  // timingSafeEqual throws on different lengths; a length says nothing secret.
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }

  const tokenVersion = Number(version);
  const expiresAt = Number(expires);
  if (
    !voterId ||
    !Number.isInteger(tokenVersion) ||
    !Number.isInteger(expiresAt) ||
    !SESSION_SHAPE.test(sessionId)
  ) {
    return null;
  }
  if (expiresAt * 1000 <= now.getTime()) return null;
  return {
    voterId,
    tokenVersion,
    startedAt: new Date((expiresAt - VOTER_COOKIE_MAX_AGE_SECONDS) * 1000),
    sessionId,
  };
}
