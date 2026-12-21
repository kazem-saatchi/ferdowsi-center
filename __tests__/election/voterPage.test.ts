import { createHmac, randomBytes } from "crypto";
import { db } from "@/lib/db";
import { getVoterPage } from "@/server/elections/voterPage";
import { electionKey, KEY_PURPOSE } from "@/server/elections/keys";
import { signVoterCookie, VOTER_COOKIE_MAX_AGE_SECONDS } from "@/server/elections/voterCookie";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));

const mockDb = db as unknown as DbMock;
const hour = 3600_000;
const now = new Date("2027-01-06T09:00:00Z");
const sessionStart = new Date(now.getTime() - 10 * 60_000);
/** This page's voting session, and another one (a copy of the link). */
const SESSION = "thisSessionAAAAAAAAAAA";
const OTHER_SESSION = "otherSessionBBBBBBBBBB";

const election = {
  id: "e1",
  title: "انتخابات هیئت مدیره",
  description: "دو سال",
  status: "OPEN",
  weighting: "PER_UNIT",
  opensAt: new Date(now.getTime() - 24 * hour),
  closesAt: new Date(now.getTime() + 24 * hour),
};
const voterRow = {
  id: "v1",
  electionId: "e1",
  personId: "o1",
  personName: "حسین کاویانی",
  phone: "09352207714",
  plaques: [212, 213],
  unitCount: 2,
  area: 84,
  weight: 2,
  tokenVersion: 1,
  tokenHash: "hash",
  tokenCipher: "cipher",
  evidence: { i1: "sealed" },
  evidenceAt: null as Date | null,
  votedAt: null as Date | null,
  channel: null as string | null,
  castDevice: null as string | null,
  castCity: null as string | null,
  castIp: "5.160.12.9",
  annulledAt: null as Date | null,
  annulledBy: null as string | null,
  annulReason: null as string | null,
  revoteAllowed: false,
  sealedBallot: { i1: "sealed-ballot" },
  ballotCheck: "check",
};

const cookie = () => signVoterCookie({ voterId: "v1", tokenVersion: 1 }, sessionStart, SESSION);
/** Evidence entered by `session`. */
const evidenceOf = (session: string) => ({ i1: "sealed", session });

function voterIs(over: Partial<typeof voterRow> = {}, electionOver: Partial<typeof election> = {}) {
  mockDb.electionVoter.findUnique.mockResolvedValue({
    ...voterRow,
    ...over,
    election: { ...election, ...electionOver },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.ELECTION_TOKEN_KEY = randomBytes(32).toString("base64");
  mockDb.electionRace.findMany.mockResolvedValue([
    {
      id: "r1",
      title: "هیئت مدیره",
      seats: 5,
      maxChoices: 5,
      candidates: [
        {
          id: "c1",
          raceId: "r1",
          ownerId: "o9",
          ownerName: "مهرداد افشار",
          personId: "o9",
          personName: "مهرداد افشار",
          isRepresentative: false,
          plaques: [105],
          mandateInfo: null,
          bio: "سوابق",
          statement: null,
          withdrawn: false,
          withdrawnAt: null,
          sortOrder: 1,
        },
      ],
    },
  ]);
});

afterAll(() => {
  delete process.env.ELECTION_TOKEN_KEY;
});

describe("the voting page", () => {
  it("says the session ended when there is no cookie, or a forged one", async () => {
    await expect(getVoterPage(undefined, {}, now)).resolves.toEqual({ kind: "expired" });
    const [, v, e, id, s] = cookie().split(".");
    await expect(getVoterPage(["v2", v, e, id, s].join("."), {}, now)).resolves.toEqual({
      kind: "expired",
    });
    expect(mockDb.electionVoter.findUnique).not.toHaveBeenCalled();
  });

  it("treats a cookie of the older format, without a session id, as an ended session", async () => {
    const expires = Math.floor(sessionStart.getTime() / 1000) + VOTER_COOKIE_MAX_AGE_SECONDS;
    const payload = `v1.1.${expires}`;
    const sig = createHmac("sha256", electionKey(KEY_PURPOSE.voterCookie))
      .update(payload, "utf8")
      .digest("base64url");
    await expect(getVoterPage(`${payload}.${sig}`, {}, now)).resolves.toEqual({ kind: "expired" });
    expect(mockDb.electionVoter.findUnique).not.toHaveBeenCalled();
  });

  it("says the link is invalid after a redirect from an unknown link, showing nothing else", async () => {
    await expect(getVoterPage(cookie(), { invalidLink: true }, now)).resolves.toEqual({ kind: "invalid" });
  });

  it("says the link is invalid once it was replaced", async () => {
    voterIs({ tokenVersion: 2 });
    await expect(getVoterPage(cookie(), {}, now)).resolves.toEqual({ kind: "invalid" });
  });

  it("asks for the identity step first, with the owner's name and plaques", async () => {
    voterIs();
    const state = await getVoterPage(cookie(), {}, now);
    expect(state).toMatchObject({
      kind: "identity",
      voter: { personName: "حسین کاویانی", plaques: [212, 213], weight: 2, weighting: "PER_UNIT" },
    });
  });

  it("asks again in a new session, even when evidence was given before", async () => {
    voterIs({ evidence: evidenceOf(OTHER_SESSION), evidenceAt: new Date(sessionStart.getTime() - 60_000) });
    await expect(getVoterPage(cookie(), {}, now)).resolves.toMatchObject({ kind: "identity" });
  });

  it("asks a session opened earlier from a copy of the link, after the owner's identity step", async () => {
    // The copy was opened at 08:50 (this cookie); the owner opened the link
    // and filled in the identity step at 08:56, in their own session.
    voterIs({ evidence: evidenceOf(OTHER_SESSION), evidenceAt: new Date(sessionStart.getTime() + 6 * 60_000) });
    await expect(getVoterPage(cookie(), {}, now)).resolves.toMatchObject({ kind: "identity" });
  });

  it("asks again for evidence without a session id (office evidence)", async () => {
    voterIs({ evidence: { i1: "sealed" }, evidenceAt: new Date(sessionStart.getTime() + 60_000) });
    await expect(getVoterPage(cookie(), {}, now)).resolves.toMatchObject({ kind: "identity" });
  });

  it("shows the ballot once the identity step was sent in this session", async () => {
    voterIs({ evidence: evidenceOf(SESSION), evidenceAt: new Date(sessionStart.getTime() + 60_000) });
    const state = await getVoterPage(cookie(), {}, now);
    expect(state.kind).toBe("ballot");
    if (state.kind !== "ballot") return;
    expect(state.races[0]).toEqual({
      id: "r1",
      title: "هیئت مدیره",
      seats: 5,
      maxChoices: 5,
      candidates: [
        {
          id: "c1",
          personName: "مهرداد افشار",
          ownerName: "مهرداد افشار",
          isRepresentative: false,
          plaques: [105],
          bio: "سوابق",
          statement: null,
          withdrawn: false,
        },
      ],
    });
  });

  it("before opensAt: a countdown and the candidates, without the owner's name", async () => {
    voterIs({}, { opensAt: new Date(now.getTime() + 2 * hour) });
    const state = await getVoterPage(cookie(), {}, now);
    expect(state.kind).toBe("notOpen");
    expect(JSON.stringify(state)).not.toContain("حسین کاویانی");
  });

  it.each([
    ["closed by an admin", { status: "CLOSED" }],
    ["past closesAt while still OPEN", { closesAt: new Date(now.getTime() - 1000) }],
    ["published", { status: "PUBLISHED" }],
  ])("says voting has ended when %s", async (_what, change) => {
    voterIs({}, change);
    await expect(getVoterPage(cookie(), {}, now)).resolves.toMatchObject({ kind: "closed" });
  });

  it("says the election was cancelled, with the reason from the log", async () => {
    voterIs({}, { status: "CANCELLED" });
    mockDb.electionAccessLog.findFirst.mockResolvedValue({ meta: { reason: "تغییر تاریخ مجمع" } });
    await expect(getVoterPage(cookie(), {}, now)).resolves.toMatchObject({
      kind: "cancelled",
      reason: "تغییر تاریخ مجمع",
    });
  });

  it("says when, from what device and where the vote was cast, and nothing of the ballot", async () => {
    const votedAt = new Date(now.getTime() - hour);
    voterIs({ votedAt, channel: "ONLINE", castDevice: "Android 13 · Chrome", castCity: "Tehran" });
    const state = await getVoterPage(cookie(), {}, now);
    expect(state).toEqual({
      kind: "voted",
      election: expect.any(Object),
      votedAt: votedAt.toISOString(),
      channel: "ONLINE",
      device: "Android 13 · Chrome",
      city: "Tehran",
    });
    const text = JSON.stringify(state);
    expect(text).not.toContain("sealed-ballot");
    expect(text).not.toContain("5.160.12.9");
  });

  it("an office vote shows the channel instead of a device", async () => {
    voterIs({ votedAt: new Date(), channel: "IN_PERSON", castDevice: "office pc", castCity: "Tehran" });
    await expect(getVoterPage(cookie(), {}, now)).resolves.toMatchObject({
      kind: "voted",
      channel: "IN_PERSON",
      device: null,
      city: null,
    });
  });

  it("an annulled vote without a revote shows the reason and the inspector", async () => {
    const annulledAt = new Date(now.getTime() - hour);
    voterIs({
      votedAt: new Date(now.getTime() - 2 * hour),
      channel: "ONLINE",
      annulledAt,
      annulledBy: "i1",
      annulReason: "شواهد هویت مطابقت ندارد",
      revoteAllowed: false,
    });
    mockDb.electionInspector.findUnique.mockResolvedValue({ personName: "مهناز کریمی" });
    await expect(getVoterPage(cookie(), {}, now)).resolves.toMatchObject({
      kind: "annulled",
      annulledAt: annulledAt.toISOString(),
      reason: "شواهد هویت مطابقت ندارد",
      inspectorName: "مهناز کریمی",
    });
  });

  it("an annulled vote with a revote allowed lets the voter vote again on the new link", async () => {
    voterIs({ annulledAt: new Date(), revoteAllowed: true, votedAt: null });
    await expect(getVoterPage(cookie(), {}, now)).resolves.toMatchObject({ kind: "identity" });
  });

  it("never sends the token, the evidence or the sealed ballot to the page", async () => {
    voterIs({ evidence: evidenceOf(SESSION), evidenceAt: new Date(sessionStart.getTime() + 60_000) });
    const state = await getVoterPage(cookie(), {}, now);
    expect(state.kind).toBe("ballot");
    const text = JSON.stringify(state);
    for (const secret of ["cipher", "\"hash\"", "sealed", "check", "09352207714", SESSION]) {
      expect(text).not.toContain(secret);
    }
  });
});
