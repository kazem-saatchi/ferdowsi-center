import { createHmac, randomBytes } from "crypto";
import { electionKey, KEY_PURPOSE } from "@/server/elections/keys";
import {
  readVoterCookie,
  signVoterCookie,
  VOTER_COOKIE_MAX_AGE_SECONDS,
  verifyVoterCookie,
} from "@/server/elections/voterCookie";

const KEY = randomBytes(32).toString("base64");
const voter = { voterId: "4f1c2b9e-0000-4000-8000-000000000001", tokenVersion: 2 };
const now = new Date("2026-12-21T10:00:00Z");

beforeEach(() => {
  process.env.ELECTION_TOKEN_KEY = KEY;
});

afterAll(() => {
  delete process.env.ELECTION_TOKEN_KEY;
});

describe("voting cookie", () => {
  it("verifies what it signed", () => {
    expect(verifyVoterCookie(signVoterCookie(voter, now), now)).toEqual(voter);
  });

  it("refuses a missing or malformed value", () => {
    expect(verifyVoterCookie(undefined, now)).toBeNull();
    expect(verifyVoterCookie("", now)).toBeNull();
    expect(verifyVoterCookie("a.b.c", now)).toBeNull();
  });

  it("refuses a changed voter id or token version", () => {
    const [, version, expires, session, sig] = signVoterCookie(voter, now).split(".");
    const otherVoter = ["someone-else", version, expires, session, sig].join(".");
    expect(verifyVoterCookie(otherVoter, now)).toBeNull();
    const [id] = signVoterCookie(voter, now).split(".");
    expect(verifyVoterCookie([id, "3", expires, session, sig].join("."), now)).toBeNull();
  });

  it("refuses a pushed-back expiry", () => {
    const [id, version, expires, session, sig] = signVoterCookie(voter, now).split(".");
    const later = String(Number(expires) + 3600);
    expect(verifyVoterCookie([id, version, later, session, sig].join("."), now)).toBeNull();
  });

  it("starts a new random session each time, signed with the rest", () => {
    const one = readVoterCookie(signVoterCookie(voter, now), now);
    const two = readVoterCookie(signVoterCookie(voter, now), now);
    expect(one?.sessionId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(two?.sessionId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(one?.sessionId).not.toBe(two?.sessionId);
    expect(one?.startedAt).toEqual(now);

    // Another session's id under this cookie's signature is refused.
    const [id, version, expires, , sig] = signVoterCookie(voter, now).split(".");
    const swapped = [id, version, expires, two!.sessionId, sig].join(".");
    expect(readVoterCookie(swapped, now)).toBeNull();
  });

  it("refuses a correctly signed cookie of the older format, without a session id", () => {
    const expires = Math.floor(now.getTime() / 1000) + VOTER_COOKIE_MAX_AGE_SECONDS;
    const payload = `${voter.voterId}.${voter.tokenVersion}.${expires}`;
    const sig = createHmac("sha256", electionKey(KEY_PURPOSE.voterCookie))
      .update(payload, "utf8")
      .digest("base64url");
    expect(readVoterCookie(`${payload}.${sig}`, now)).toBeNull();
    expect(verifyVoterCookie(`${payload}.${sig}`, now)).toBeNull();
  });

  it("refuses a changed signature, or one made with another key", () => {
    const value = signVoterCookie(voter, now);
    // Flip a bit of the decoded signature. Swapping a character of the text
    // instead is flaky: with a random key it is sometimes already the
    // replacement (1 run in 64), and the "changed" cookie is the same one.
    const [id, version, expires, session, sig] = value.split(".");
    const bytes = Buffer.from(sig, "base64url");
    bytes[0] ^= 1;
    const flipped = [id, version, expires, session, bytes.toString("base64url")].join(".");
    expect(flipped).not.toBe(value);
    expect(verifyVoterCookie(flipped, now)).toBeNull();
    process.env.ELECTION_TOKEN_KEY = randomBytes(32).toString("base64");
    expect(verifyVoterCookie(value, now)).toBeNull();
  });

  it("expires after 30 minutes", () => {
    const value = signVoterCookie(voter, now);
    const justBefore = new Date(now.getTime() + VOTER_COOKIE_MAX_AGE_SECONDS * 1000 - 1000);
    const atExpiry = new Date(now.getTime() + VOTER_COOKIE_MAX_AGE_SECONDS * 1000);
    expect(verifyVoterCookie(value, justBefore)).toEqual(voter);
    expect(verifyVoterCookie(value, atExpiry)).toBeNull();
  });

});
