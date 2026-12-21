// The identity step belongs to the voting session that filled it in. One
// voter row in memory, with the conditional updates evaluated against it the
// way Postgres would, so the identity step, the voting page and the cast are
// checked together.

import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { castOnlineBallot, CookieVoter, submitIdentity } from "@/server/elections/voting";
import { getVoterPage } from "@/server/elections/voterPage";
import { readVoterCookie, signVoterCookie } from "@/server/elections/voterCookie";
import { generateInspectorKeyPair, InspectorKeyPair } from "@/lib/election/sealOpen";
import type { RequestDevice } from "@/server/elections/device";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));

const mockDb = db as unknown as DbMock;
const at = (hhmm: string) => new Date(`2027-01-06T${hhmm}:00Z`);

const election = {
  id: "e1",
  title: "انتخابات هیئت مدیره",
  description: null,
  status: "OPEN",
  weighting: "PER_UNIT",
  opensAt: at("06:00"),
  closesAt: at("18:00"),
};

const device: RequestDevice = {
  ip: "5.160.12.9",
  userAgent: "Mozilla/5.0 (Linux; Android 13; K) Chrome/124.0.0.0 Mobile",
  acceptLanguage: "fa-IR",
  country: "IR",
  city: "Tehran",
  model: null,
  platform: null,
  platformVersion: null,
};

const identity = {
  nationalId: "0012354718",
  birthDate: { year: 1358, month: 7, day: 14 },
  declared: true as const,
  browser: {},
};
const ballot = {
  races: [{ raceId: "r1", blank: false, candidateIds: ["c1"] }],
  browser: {},
};

type Row = Record<string, unknown>;
let row: Row;
let key: InspectorKeyPair;

/** The subset of a Prisma where clause the voter updates use. */
function matches(where: Record<string, unknown>, r: Row): boolean {
  return Object.entries(where).every(([field, cond]) => {
    if (field === "OR") return (cond as Record<string, unknown>[]).some((c) => matches(c, r));
    const value = r[field];
    if (cond && typeof cond === "object" && !(cond instanceof Date)) {
      const c = cond as { gte?: Date; path?: string[]; equals?: unknown };
      if (c.gte) return value instanceof Date && value.getTime() >= c.gte.getTime();
      if (c.path) {
        let v: unknown = value;
        for (const p of c.path) v = v && typeof v === "object" ? (v as Row)[p] : undefined;
        return v === c.equals;
      }
      throw new Error(`unsupported condition on ${field}`);
    }
    if (cond instanceof Date) return value instanceof Date && value.getTime() === cond.getTime();
    return value === cond;
  });
}

beforeAll(async () => {
  key = await generateInspectorKeyPair();
});

beforeEach(() => {
  jest.clearAllMocks();
  process.env.ELECTION_TOKEN_KEY = randomBytes(32).toString("base64");
  row = {
    id: "v1",
    electionId: "e1",
    personName: "حسین کاویانی",
    plaques: [212],
    unitCount: 1,
    weight: 1,
    tokenVersion: 1,
    evidence: null,
    evidenceAt: null,
    votedAt: null,
    annulledAt: null,
    annulledBy: null,
    annulReason: null,
    revoteAllowed: false,
  };
  mockDb.$queryRaw.mockImplementation(async () => [election]);
  mockDb.electionInspector.findMany.mockResolvedValue([{ id: "i1", publicKey: key.publicKeyJwk }]);
  mockDb.electionRace.findMany.mockResolvedValue([
    {
      id: "r1",
      title: "هیئت مدیره",
      seats: 5,
      maxChoices: 5,
      candidates: [{ id: "c1", withdrawn: false, personName: "مهرداد افشار", plaques: [105] }],
    },
  ]);
  mockDb.electionVoter.findUnique.mockImplementation(async () => ({ ...row, election }));
  mockDb.electionVoter.updateMany.mockImplementation(async ({ where, data }) => {
    if (!matches(where, row)) return { count: 0 };
    row = { ...row, ...data };
    return { count: 1 };
  });
  mockDb.ballot.create.mockImplementation(async ({ data }) => ({ id: data.id }));
  mockDb.ballotChoice.createMany.mockResolvedValue({ count: 1 });
  mockDb.electionTally.update.mockResolvedValue({});
  mockDb.electionAccessLog.create.mockResolvedValue({});
  mockDb.electionAccessLog.findFirst.mockResolvedValue(null);
});

afterAll(() => {
  delete process.env.ELECTION_TOKEN_KEY;
});

/** Opening the link at `time`: a new cookie, a new session. */
function open(time: Date): { cookie: string; voter: () => CookieVoter } {
  const cookie = signVoterCookie({ voterId: "v1", tokenVersion: 1 }, time);
  const session = readVoterCookie(cookie, time)!;
  return {
    cookie,
    voter: () =>
      ({
        ...row,
        election,
        sessionStartedAt: session.startedAt,
        sessionId: session.sessionId,
      }) as unknown as CookieVoter,
  };
}

describe("the identity step belongs to its voting session", () => {
  it("refuses a session opened from a copy of the link before the owner's identity step", async () => {
    const copy = open(at("10:00"));
    const owner = open(at("10:05"));
    await submitIdentity(identity, owner.voter(), device, at("10:06"));

    // The copy refreshes: still the identity step, not the ballot.
    await expect(getVoterPage(copy.cookie, {}, at("10:07"))).resolves.toMatchObject({
      kind: "identity",
    });
    // And a ballot sent from it anyway is refused, with nothing written.
    await expect(castOnlineBallot(ballot, copy.voter(), device, at("10:07"))).rejects.toThrow(
      errorMSG.identityRequired
    );
    expect(row.votedAt).toBeNull();
    expect(mockDb.ballot.create).not.toHaveBeenCalled();
    expect(mockDb.electionTally.update).not.toHaveBeenCalled();
  });

  it("lets the session that filled in the identity step vote", async () => {
    const owner = open(at("10:05"));
    await submitIdentity(identity, owner.voter(), device, at("10:06"));
    await expect(getVoterPage(owner.cookie, {}, at("10:07"))).resolves.toMatchObject({
      kind: "ballot",
    });
    const result = await castOnlineBallot(ballot, owner.voter(), device, at("10:07"));
    expect(result.receiptCode).toHaveLength(8);
    expect(row.votedAt).toEqual(at("10:07"));
  });

  it("lets another session vote once it fills in the identity step itself", async () => {
    const owner = open(at("10:05"));
    await submitIdentity(identity, owner.voter(), device, at("10:06"));
    const other = open(at("10:00"));
    await submitIdentity(identity, other.voter(), device, at("10:08"));

    // The new evidence replaced the owner's, which the log keeps, sealed.
    const resubmit = mockDb.electionAccessLog.create.mock.calls[1][0].data;
    expect(resubmit.meta).toMatchObject({ resubmitted: true });
    expect(resubmit.meta.sealedPrevious).toBeDefined();

    // Now the owner's session is the one that has to fill it in again.
    await expect(getVoterPage(owner.cookie, {}, at("10:09"))).resolves.toMatchObject({
      kind: "identity",
    });
    await expect(castOnlineBallot(ballot, owner.voter(), device, at("10:09"))).rejects.toThrow(
      errorMSG.identityRequired
    );
    await expect(
      castOnlineBallot(ballot, other.voter(), device, at("10:09"))
    ).resolves.toMatchObject({ message: expect.any(String) });
    expect(row.votedAt).toEqual(at("10:09"));
  });

  it("refuses evidence from an earlier visit of the same browser's previous session", async () => {
    const first = open(at("09:00"));
    await submitIdentity(identity, first.voter(), device, at("09:01"));
    const second = open(at("10:00"));
    await expect(castOnlineBallot(ballot, second.voter(), device, at("10:01"))).rejects.toThrow(
      errorMSG.identityRequired
    );
  });
});
