// Sealing to the inspectors: the server half of the election's crypto.
//
// The link from a voter to their ballot, and the identity evidence a voter
// enters, are stored only as one sealed box per inspector public key. The
// server can seal but never open: inspectors make their key pair in their own
// browser (lib/election/sealOpen.ts) and only the public half is stored. So no
// admin, and nobody with the database alone, can tell how anyone voted.
//
// ECIES: ECDH P-256 with a fresh ephemeral key per box, HKDF-SHA256,
// AES-256-GCM. The format is described in lib/election/sealFormat.ts.

import { createCipheriv, createECDH, hkdfSync, randomBytes } from "crypto";
import {
  SEAL_INFO,
  SEAL_IV_BYTES,
  SEAL_VERSION,
} from "@/lib/election/sealFormat";
import { errorMSG } from "@/utils/messages";

export interface SealRecipient {
  id: string;
  /** JWK string from ElectionInspector.publicKey; null while not set up. */
  publicKey: string | null;
}

/** `{[inspectorId]: sealed box}`, as stored in ElectionVoter.evidence and
 *  ElectionVoter.sealedBallot. */
export type SealedForInspectors = Record<string, string>;

/** The raw uncompressed point (0x04 || x || y) of a P-256 public JWK. Refuses
 *  anything else, including a JWK with a private part: the server must never
 *  hold an inspector's private key, even by mistake. */
export function publicKeyPoint(jwk: string): Buffer {
  let key: Record<string, unknown>;
  try {
    key = JSON.parse(jwk);
  } catch {
    throw new Error(errorMSG.invalidInspectorKey);
  }
  if (
    !key ||
    key.kty !== "EC" ||
    key.crv !== "P-256" ||
    typeof key.x !== "string" ||
    typeof key.y !== "string" ||
    "d" in key
  ) {
    throw new Error(errorMSG.invalidInspectorKey);
  }
  const x = Buffer.from(key.x, "base64url");
  const y = Buffer.from(key.y, "base64url");
  if (x.length !== 32 || y.length !== 32) {
    throw new Error(errorMSG.invalidInspectorKey);
  }
  return Buffer.concat([Buffer.from([4]), x, y]);
}

/** Seals `payload` (any JSON value) to one public key. */
export function sealTo(publicKeyJwk: string, payload: unknown): string {
  const recipient = publicKeyPoint(publicKeyJwk);
  const ephemeral = createECDH("prime256v1");
  const ephemeralPublic = ephemeral.generateKeys();
  // Throws if the point is not on the curve.
  const shared = ephemeral.computeSecret(recipient);
  const key = Buffer.from(
    hkdfSync("sha256", shared, ephemeralPublic, SEAL_INFO, 32)
  );

  const iv = randomBytes(SEAL_IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([
    cipher.update(JSON.stringify(payload), "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return [
    SEAL_VERSION,
    ephemeralPublic.toString("base64url"),
    iv.toString("base64url"),
    body.toString("base64url"),
  ].join(".");
}

/** One sealed copy of `payload` per inspector. Refuses when there are no
 *  inspectors or one has no key yet: sealing to fewer keys would leave that
 *  inspector unable to check this vote, and to none would lose it. */
export function sealForInspectors(
  inspectors: readonly SealRecipient[],
  payload: unknown
): SealedForInspectors {
  if (inspectors.length === 0) {
    throw new Error(errorMSG.electionHasNoInspectors);
  }
  const sealed: SealedForInspectors = {};
  for (const inspector of inspectors) {
    if (!inspector.publicKey) {
      throw new Error(errorMSG.inspectorKeyMissing);
    }
    sealed[inspector.id] = sealTo(inspector.publicKey, payload);
  }
  return sealed;
}
