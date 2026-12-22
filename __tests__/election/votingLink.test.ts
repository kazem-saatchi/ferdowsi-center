import { randomBytes } from "crypto";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { GET, HEAD } from "@/app/(routes)/(public)/v/[token]/route";
import { openVotingLink } from "@/server/elections/voting";
import { hashToken, newToken } from "@/server/elections/tokens";
import { readVoterCookie, VOTER_COOKIE } from "@/server/elections/voterCookie";
import type { RequestDevice } from "@/server/elections/device";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));

const mockDb = db as unknown as DbMock;
const now = new Date("2027-01-06T09:00:00Z");
const CHROME =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36";
const device: RequestDevice = {
  ip: "5.160.12.9",
  userAgent: CHROME,
  acceptLanguage: "fa-IR",
  country: "IR",
  city: "Tehran",
  model: null,
  platform: null,
  platformVersion: null,
};

let token: string;

beforeEach(() => {
  jest.clearAllMocks();
  process.env.ELECTION_TOKEN_KEY = randomBytes(32).toString("base64");
  token = newToken();
  mockDb.electionVoter.findUnique.mockImplementation(async ({ where }) =>
    where.tokenHash === hashToken(token) ? { id: "v1", electionId: "e1", tokenVersion: 2 } : null
  );
  mockDb.electionVoter.updateMany.mockResolvedValue({ count: 1 });
  mockDb.electionAccessLog.create.mockResolvedValue({});
});

afterAll(() => {
  delete process.env.ELECTION_TOKEN_KEY;
});

/** Everything handed to the database, as text. */
const everythingWritten = () =>
  JSON.stringify([
    mockDb.electionVoter.findUnique.mock.calls,
    mockDb.electionVoter.updateMany.mock.calls,
    mockDb.electionAccessLog.create.mock.calls,
  ]);

describe("opening a voting link", () => {
  it("finds the voter by the token's hash and returns a cookie for that link's version", async () => {
    const result = await openVotingLink(token, device, now);
    expect(mockDb.electionVoter.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: hashToken(token) },
      select: { id: true, electionId: true, tokenVersion: true },
    });
    expect(result.ok).toBe(true);
    const cookie = readVoterCookie(result.ok ? result.cookie : "", now);
    expect(cookie).toEqual({
      voterId: "v1",
      tokenVersion: 2,
      startedAt: now,
      sessionId: expect.stringMatching(/^[A-Za-z0-9_-]{22}$/),
    });
  });

  it("sets firstOpenedAt only the first time, and logs LINK_OPENED with the device", async () => {
    await openVotingLink(token, device, now);
    expect(mockDb.electionVoter.updateMany).toHaveBeenCalledWith({
      where: { id: "v1", firstOpenedAt: null },
      data: { firstOpenedAt: now },
    });
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data).toMatchObject({
      electionId: "e1",
      voterId: "v1",
      event: "LINK_OPENED",
      actorId: null,
      ip: "5.160.12.9",
      userAgent: CHROME,
      country: "IR",
      city: "Tehran",
      meta: { tokenVersion: 2, acceptLanguage: "fa-IR" },
    });
  });

  it("never writes the token anywhere", async () => {
    await openVotingLink(token, device, now);
    const written = JSON.stringify([
      mockDb.electionVoter.updateMany.mock.calls,
      mockDb.electionAccessLog.create.mock.calls,
    ]);
    expect(written).not.toContain(token);
  });

  it("refuses a replaced (reissued) or unknown token, and logs nothing", async () => {
    const old = newToken();
    await expect(openVotingLink(old, device, now)).resolves.toEqual({ ok: false });
    expect(mockDb.electionVoter.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { tokenHash: hashToken(old) } })
    );
    expect(mockDb.electionVoter.updateMany).not.toHaveBeenCalled();
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it.each(["", "short", "x".repeat(23), "abc/def+ghi=jklmnopqrs", "../../etc/passwd....."])(
    "refuses %p without a lookup",
    async (bad) => {
      await expect(openVotingLink(bad, device, now)).resolves.toEqual({ ok: false });
      expect(mockDb.electionVoter.findUnique).not.toHaveBeenCalled();
    }
  );
});

describe("GET /v/<token>", () => {
  const request = (t: string, ua = CHROME) =>
    new NextRequest(`https://vote.example/v/${t}`, {
      headers: { "user-agent": ua, "x-forwarded-for": "5.160.12.9" },
    });

  it("sets the voting cookie (httpOnly, Lax) and redirects to /v, without the token", async () => {
    const response = await GET(request(token), { params: Promise.resolve({ token }) });
    expect(response.status).toBe(303);
    const location = response.headers.get("location")!;
    expect(new URL(location).pathname).toBe("/v");
    expect(location).not.toContain(token);
    const setCookie = response.headers.get("set-cookie")!;
    expect(setCookie).toContain(`${VOTER_COOKIE}=`);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    expect(setCookie).toMatch(/Path=\//);
    expect(setCookie).not.toContain(token);
    const value = response.cookies.get(VOTER_COOKIE)!.value;
    expect(readVoterCookie(value)).toMatchObject({ voterId: "v1", tokenVersion: 2 });
  });

  it("sends no-referrer, noindex, no-store and asks for the client hints", async () => {
    const response = await GET(request(token), { params: Promise.resolve({ token }) });
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("accept-ch")).toContain("Sec-CH-UA-Model");
  });

  it("sends a replaced or unknown link to the 'invalid' page and ends any session", async () => {
    const old = newToken();
    const response = await GET(request(old), { params: Promise.resolve({ token: old }) });
    expect(response.status).toBe(303);
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/v");
    expect(location.searchParams.get("s")).toBe("invalid");
    expect(response.cookies.get(VOTER_COOKIE)?.value).toBe("");
    expect(response.headers.get("set-cookie")).toMatch(/Max-Age=0/i);
  });

  it("opens nothing for a link-preview robot", async () => {
    const response = await GET(request(token, "WhatsApp/2.23.20.0 A"), { params: Promise.resolve({ token }) });
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(mockDb.electionVoter.findUnique).not.toHaveBeenCalled();
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
    expect(await response.text()).not.toContain(token);
  });

  it("answers HEAD without opening anything", async () => {
    const response = HEAD();
    expect(response.status).toBe(200);
    expect(mockDb.electionVoter.findUnique).not.toHaveBeenCalled();
  });

  it("does not print the token", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      jest.spyOn(console, m).mockImplementation(() => undefined)
    );
    await GET(request(token), { params: Promise.resolve({ token }) });
    for (const spy of spies) {
      expect(JSON.stringify(spy.mock.calls)).not.toContain(token);
      spy.mockRestore();
    }
    expect(everythingWritten()).not.toContain(token);
  });
});
