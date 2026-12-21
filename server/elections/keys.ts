// The election's one server secret, ELECTION_TOKEN_KEY, and the keys derived
// from it. Each use gets its own key through HKDF with a distinct label, so
// the key that encrypts voting tokens is never also the key that signs the
// voting cookie.
//
// Read lazily, on first use, so importing an election module never fails a
// build or a page that does not touch elections.

import { hkdfSync } from "crypto";

export const ELECTION_TOKEN_KEY_ENV = "ELECTION_TOKEN_KEY";

/** Labels for the derived keys. Changing one invalidates everything made with
 *  it (stored token ciphers, live voting cookies), so add new ones instead. */
export const KEY_PURPOSE = {
  tokenCipher: "ferdowsi-election token-cipher v1",
  voterCookie: "ferdowsi-election voter-cookie v1",
} as const;

export type KeyPurpose = (typeof KEY_PURPOSE)[keyof typeof KEY_PURPOSE];

/** The 32 bytes of ELECTION_TOKEN_KEY. A missing or short key is a deployment
 *  mistake, so the message names the variable rather than pretending the
 *  link is bad. */
function masterKey(): Buffer {
  const raw = process.env[ELECTION_TOKEN_KEY_ENV];
  if (!raw) {
    throw new Error(
      `${ELECTION_TOKEN_KEY_ENV} is not set. Generate one with: node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
    );
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) {
    throw new Error(
      `${ELECTION_TOKEN_KEY_ENV} must be 32 random bytes in base64 (got ${key.length} bytes).`
    );
  }
  return key;
}

/** A 32-byte key for one purpose, derived from ELECTION_TOKEN_KEY. */
export function electionKey(purpose: KeyPurpose): Buffer {
  return Buffer.from(
    hkdfSync("sha256", masterKey(), Buffer.alloc(0), purpose, 32)
  );
}
