// Voting tokens: the secret in each voter's link (/v/<token>).
//
// The database keeps two things, never the token itself:
// - tokenHash (SHA-256), to find the voter when the link is opened;
// - tokenCipher (AES-256-GCM), so an admin can copy or resend the same link
//   without issuing a new one. Without ELECTION_TOKEN_KEY, which lives only in
//   the deployment's environment, a database dump yields no working links.
//
// A plain hash is enough for lookup: the token is 128 random bits, so there is
// nothing to guess, unlike a password.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { electionKey, KEY_PURPOSE } from "./keys";

const CIPHER_VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** 16 random bytes, base64url: 22 characters, safe in a URL and an SMS. */
export function newToken(): string {
  return randomBytes(16).toString("base64url");
}

/** SHA-256 of the token, hex. What ElectionVoter.tokenHash holds. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** AES-256-GCM of the token: `v1.<iv>.<ciphertext+tag>`, base64url parts. */
export function encryptToken(token: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(
    "aes-256-gcm",
    electionKey(KEY_PURPOSE.tokenCipher),
    iv
  );
  const body = Buffer.concat([
    cipher.update(token, "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return [CIPHER_VERSION, iv.toString("base64url"), body.toString("base64url")].join(".");
}

/** The token back from `encryptToken`. Throws on a wrong key or any change to
 *  the stored value: GCM authenticates it, so it never returns a wrong token. */
export function decryptToken(cipherText: string): string {
  const [version, ivPart, bodyPart, ...rest] = cipherText.split(".");
  if (version !== CIPHER_VERSION || !ivPart || !bodyPart || rest.length) {
    throw new Error("Unknown token cipher format.");
  }
  const iv = Buffer.from(ivPart, "base64url");
  const body = Buffer.from(bodyPart, "base64url");
  if (iv.length !== IV_BYTES || body.length <= TAG_BYTES) {
    throw new Error("Unknown token cipher format.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    electionKey(KEY_PURPOSE.tokenCipher),
    iv
  );
  decipher.setAuthTag(body.subarray(body.length - TAG_BYTES));
  return Buffer.concat([
    decipher.update(body.subarray(0, body.length - TAG_BYTES)),
    decipher.final(),
  ]).toString("utf8");
}
