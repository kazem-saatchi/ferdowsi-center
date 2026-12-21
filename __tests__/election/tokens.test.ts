import { randomBytes } from "crypto";
import {
  decryptToken,
  encryptToken,
  hashToken,
  newToken,
} from "@/server/elections/tokens";

const KEY = randomBytes(32).toString("base64");
const OTHER_KEY = randomBytes(32).toString("base64");

beforeEach(() => {
  process.env.ELECTION_TOKEN_KEY = KEY;
});

afterAll(() => {
  delete process.env.ELECTION_TOKEN_KEY;
});

describe("election tokens", () => {
  it("makes 22-character base64url tokens, each different", () => {
    const tokens = new Set(Array.from({ length: 50 }, newToken));
    expect(tokens.size).toBe(50);
    for (const token of Array.from(tokens)) {
      expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    }
  });

  it("hashes to SHA-256 hex, the same every time", () => {
    const token = newToken();
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).not.toBe(hashToken(newToken()));
  });

  it("encrypts and decrypts back to the token", () => {
    const token = newToken();
    const cipher = encryptToken(token);
    expect(cipher).not.toContain(token);
    expect(cipher).not.toBe(encryptToken(token)); // fresh IV each time
    expect(decryptToken(cipher)).toBe(token);
  });

  it("refuses to decrypt with a different key", () => {
    const cipher = encryptToken(newToken());
    process.env.ELECTION_TOKEN_KEY = OTHER_KEY;
    expect(() => decryptToken(cipher)).toThrow();
  });

  it("refuses a changed cipher text", () => {
    const cipher = encryptToken(newToken());
    const [v, iv, body] = cipher.split(".");
    const bytes = Buffer.from(body, "base64url");
    bytes[0] ^= 1;
    expect(() =>
      decryptToken([v, iv, bytes.toString("base64url")].join("."))
    ).toThrow();
  });

  it("names the variable when the key is missing or the wrong size", () => {
    delete process.env.ELECTION_TOKEN_KEY;
    expect(() => encryptToken("x")).toThrow(/ELECTION_TOKEN_KEY is not set/);
    process.env.ELECTION_TOKEN_KEY = randomBytes(16).toString("base64");
    expect(() => encryptToken("x")).toThrow(/32 random bytes/);
  });
});
