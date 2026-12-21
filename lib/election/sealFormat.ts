// The sealed-box format shared by server/elections/seal.ts (Node, seals) and
// lib/election/sealOpen.ts (the inspector's browser, opens). Plain constants
// only, so both sides can import it.
//
// A sealed box is one string:
//
//   v1.<ephemeral public key>.<iv>.<ciphertext + GCM tag>
//
// every part base64url. The ephemeral public key is the raw uncompressed P-256
// point (65 bytes, 0x04 || x || y). Opening it:
//   shared = ECDH(inspector private key, ephemeral public key)   (32 bytes, x)
//   key    = HKDF-SHA256(shared, salt = ephemeral public key, info = SEAL_INFO)
//   plain  = AES-256-GCM-decrypt(key, iv, ciphertext + tag), UTF-8 JSON
//
// A fresh ephemeral key per box means each box has its own AES key, and two
// boxes of the same payload for two inspectors share nothing.

export const SEAL_VERSION = "v1";
export const SEAL_INFO = "ferdowsi-election seal v1";
export const SEAL_IV_BYTES = 12;
export const SEAL_TAG_BYTES = 16;
export const SEAL_POINT_BYTES = 65;
