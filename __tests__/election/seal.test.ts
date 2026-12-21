import { sealForInspectors, sealTo } from "@/server/elections/seal";
import { generateInspectorKeyPair, openSealed } from "@/lib/election/sealOpen";
import { errorMSG } from "@/utils/messages";

// The server seals with Node's crypto; the inspector's browser opens with
// WebCrypto. Node has WebCrypto on globalThis.crypto, so both halves run here.

const payload = { ballotId: "b-1", nonce: "n0nce", note: "رأی" };

describe("sealing to inspectors", () => {
  it("opens what the server sealed, for one inspector", async () => {
    const keys = await generateInspectorKeyPair();
    const sealed = sealForInspectors([{ id: "i1", publicKey: keys.publicKeyJwk }], payload);
    expect(Object.keys(sealed)).toEqual(["i1"]);
    expect(sealed.i1).toMatch(/^v1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    await expect(openSealed(keys.privateKeyJwk, sealed.i1)).resolves.toEqual(payload);
  });

  it("gives each of two inspectors a copy only their own key opens", async () => {
    const a = await generateInspectorKeyPair();
    const b = await generateInspectorKeyPair();
    const sealed = sealForInspectors(
      [
        { id: "a", publicKey: a.publicKeyJwk },
        { id: "b", publicKey: b.publicKeyJwk },
      ],
      payload
    );
    await expect(openSealed(a.privateKeyJwk, sealed.a)).resolves.toEqual(payload);
    await expect(openSealed(b.privateKeyJwk, sealed.b)).resolves.toEqual(payload);
    await expect(openSealed(a.privateKeyJwk, sealed.b)).rejects.toThrow();
    await expect(openSealed(b.privateKeyJwk, sealed.a)).rejects.toThrow();
  });

  it("refuses a box opened with the wrong key", async () => {
    const right = await generateInspectorKeyPair();
    const wrong = await generateInspectorKeyPair();
    const sealed = sealTo(right.publicKeyJwk, payload);
    await expect(openSealed(wrong.privateKeyJwk, sealed)).rejects.toThrow();
  });

  it("refuses a box whose ciphertext was changed", async () => {
    const keys = await generateInspectorKeyPair();
    const [v, point, iv, body] = sealTo(keys.publicKeyJwk, payload).split(".");
    const bytes = Buffer.from(body, "base64url");
    bytes[bytes.length - 20] ^= 1;
    const tampered = [v, point, iv, bytes.toString("base64url")].join(".");
    await expect(openSealed(keys.privateKeyJwk, tampered)).rejects.toThrow();
  });

  it("refuses a box whose ephemeral key was swapped", async () => {
    const keys = await generateInspectorKeyPair();
    const first = sealTo(keys.publicKeyJwk, payload).split(".");
    const second = sealTo(keys.publicKeyJwk, payload).split(".");
    const mixed = [first[0], second[1], first[2], first[3]].join(".");
    await expect(openSealed(keys.privateKeyJwk, mixed)).rejects.toThrow();
  });

  it("refuses to seal when an inspector has no key, or there are none", async () => {
    const keys = await generateInspectorKeyPair();
    expect(() =>
      sealForInspectors(
        [
          { id: "a", publicKey: keys.publicKeyJwk },
          { id: "b", publicKey: null },
        ],
        payload
      )
    ).toThrow(errorMSG.inspectorKeyMissing);
    expect(() => sealForInspectors([], payload)).toThrow(
      errorMSG.electionHasNoInspectors
    );
  });

  it("refuses a private key handed in as a public key", async () => {
    const keys = await generateInspectorKeyPair();
    expect(() => sealTo(keys.privateKeyJwk, payload)).toThrow(
      errorMSG.invalidInspectorKey
    );
    expect(() => sealTo("not json", payload)).toThrow(errorMSG.invalidInspectorKey);
  });

  it("keeps the private key out of the public JWK", async () => {
    const keys = await generateInspectorKeyPair();
    expect(JSON.parse(keys.publicKeyJwk)).toEqual({
      kty: "EC",
      crv: "P-256",
      x: expect.any(String),
      y: expect.any(String),
    });
    expect(JSON.parse(keys.privateKeyJwk).d).toEqual(expect.any(String));
  });
});
