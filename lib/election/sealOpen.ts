// The inspector's half of the election's crypto. Runs in the inspector's
// browser only, with WebCrypto: the private key is made here, saved to a file
// the inspector keeps, and used here to open sealed boxes. It never reaches
// the server, so this module imports nothing from Node or the server.
//
// Opens what server/elections/seal.ts seals; the format is in ./sealFormat.

import {
  SEAL_INFO,
  SEAL_IV_BYTES,
  SEAL_POINT_BYTES,
  SEAL_TAG_BYTES,
  SEAL_VERSION,
} from "./sealFormat";

const EC = { name: "ECDH", namedCurve: "P-256" } as const;

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) {
    // WebCrypto exists only in a secure context (https or localhost).
    throw new Error("WebCrypto is not available. Open this page over https.");
  }
  return s;
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export interface InspectorKeyPair {
  /** Stored on ElectionInspector.publicKey. */
  publicKeyJwk: string;
  /** Saved to the inspector's key file. Never sent to the server. */
  privateKeyJwk: string;
}

/** A new P-256 key pair for one inspector, both halves as JWK strings. */
export async function generateInspectorKeyPair(): Promise<InspectorKeyPair> {
  const pair = await subtle().generateKey(EC, true, ["deriveBits"]);
  const pub = await subtle().exportKey("jwk", pair.publicKey);
  const priv = await subtle().exportKey("jwk", pair.privateKey);
  return {
    // Only what the server needs; key_ops and ext mean nothing to it.
    publicKeyJwk: JSON.stringify({ kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }),
    privateKeyJwk: JSON.stringify({
      kty: priv.kty,
      crv: priv.crv,
      x: priv.x,
      y: priv.y,
      d: priv.d,
    }),
  };
}

/** Opens a box made by `sealTo`/`sealForInspectors` with the inspector's
 *  private key. Rejects on the wrong key or any change to the box: GCM
 *  authenticates it, so it never returns a wrong payload. */
export async function openSealed<T = unknown>(
  privateKeyJwk: string,
  sealed: string
): Promise<T> {
  const [version, pointPart, ivPart, bodyPart, ...rest] = sealed.split(".");
  if (version !== SEAL_VERSION || !pointPart || !ivPart || !bodyPart || rest.length) {
    throw new Error("Unknown sealed format.");
  }
  const point = fromBase64Url(pointPart);
  const iv = fromBase64Url(ivPart);
  const body = fromBase64Url(bodyPart);
  if (
    point.length !== SEAL_POINT_BYTES ||
    iv.length !== SEAL_IV_BYTES ||
    body.length < SEAL_TAG_BYTES
  ) {
    throw new Error("Unknown sealed format.");
  }

  const jwk = JSON.parse(privateKeyJwk) as JsonWebKey;
  const privateKey = await subtle().importKey(
    "jwk",
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d },
    EC,
    false,
    ["deriveBits"]
  );
  const ephemeral = await subtle().importKey("raw", point, EC, false, []);
  const shared = await subtle().deriveBits(
    { name: "ECDH", public: ephemeral },
    privateKey,
    256
  );

  const hkdfKey = await subtle().importKey("raw", shared, "HKDF", false, [
    "deriveKey",
  ]);
  const aesKey = await subtle().deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: point,
      info: new TextEncoder().encode(SEAL_INFO),
    },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );
  // WebCrypto takes the GCM tag appended to the ciphertext, as stored.
  const plain = await subtle().decrypt({ name: "AES-GCM", iv }, aesKey, body);
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}
