import { createHash } from "crypto";
import { db } from "@/lib/db";
import {
  ballotCheckOf,
  castBallot,
  castOnlineBallot,
  CookieVoter,
  newReceiptCode,
  planBallot,
} from "@/server/elections/voting";
import { generateInspectorKeyPair, InspectorKeyPair, openSealed } from "@/lib/election/sealOpen";
import { RECEIPT_ALPHABET } from "@/lib/election/receipt";
import type { RequestDevice } from "@/server/elections/device";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));

const mockDb = db as unknown as DbMock;
const hour = 3600_000;
const now = new Date("2027-01-06T09:00:00Z");
const sessionStartedAt = new Date(now.getTime() - 5 * 60_000);
const sessionId = "thisSessionAAAAAAAAAAA";

const openElection = {
  id: "e1",
  status: "OPEN",
  opensAt: new Date(now.getTime() - 24 * hour),
  closesAt: new Date(now.getTime() + 24 * hour),
};

const RACES = [
  {
    id: "r1",
    title: "هیئت مدیره",
    maxChoices: 2,
    candidates: [
      { id: "c1", withdrawn: false },
      { id: "c2", withdrawn: false },
      { id: "c3", withdrawn: false },
      { id: "c9", withdrawn: true },
    ],
  },
  {
    id: "r2",
    title: "بازرس",
    maxChoices: 1,
    candidates: [{ id: "c5", withdrawn: false }],
  },
];

const device: RequestDevice = {
  ip: "5.160.12.9",
  userAgent: "Mozilla/5.0 (Linux; Android 13; K) AppleWebKit/537.36 Chrome/124.0.0.0 Mobile Safari/537.36",
  acceptLanguage: "fa-IR",
  country: "IR",
  city: "Tehran",
  model: "SM-A525F",
  platform: "Android",
  platformVersion: "13.0.0",
};

const voter = {
  id: "v1",
  electionId: "e1",
  weight: 3,
  tokenVersion: 1,
  sessionStartedAt,
  sessionId,
} as unknown as CookieVoter;

const ballot = {
  races: [
    { raceId: "r1", blank: false, candidateIds: ["c2", "c1"] },
    { raceId: "r2", blank: true, candidateIds: [] },
  ],
};

let keyA: InspectorKeyPair;
let keyB: InspectorKeyPair;
let voted: boolean;

beforeAll(async () => {
  keyA = await generateInspectorKeyPair();
  keyB = await generateInspectorKeyPair();
});

beforeEach(() => {
  jest.clearAllMocks();
  voted = false;
  mockDb.$queryRaw.mockImplementation(async () => [openElection]);
  mockDb.electionInspector.findMany.mockResolvedValue([
    { id: "ia", publicKey: keyA.publicKeyJwk },
    { id: "ib", publicKey: keyB.publicKeyJwk },
  ]);
  mockDb.electionRace.findMany.mockResolvedValue(RACES);
  // Like Postgres: of two updates of the same row, the second waits and then
  // re-checks its WHERE against what the first wrote.
  mockDb.electionVoter.updateMany.mockImplementation(async ({ where }) => {
    if (where.votedAt === null && !voted) {
      voted = true;
      return { count: 1 };
    }
    return { count: 0 };
  });
  mockDb.electionVoter.findUnique.mockImplementation(async () => ({
    votedAt: voted ? now : null,
    annulledAt: null,
    revoteAllowed: false,
    tokenVersion: 1,
    evidence: null,
  }));
  mockDb.ballot.create.mockImplementation(async ({ data }) => ({ id: data.id }));
  mockDb.ballotChoice.createMany.mockResolvedValue({ count: 2 });
  mockDb.electionTally.update.mockResolvedValue({});
  mockDb.electionAccessLog.create.mockResolvedValue({});
});

const castOnline = (data: object = ballot) =>
  castOnlineBallot({ ...(data as typeof ballot), browser: { timeZone: "Asia/Tehran" } }, voter, device, now);

const voterUpdate = () => mockDb.electionVoter.updateMany.mock.calls[0][0];
const createdBallot = () => mockDb.ballot.create.mock.calls[0][0].data;
const nothingWritten = () => {
  expect(mockDb.ballot.create).not.toHaveBeenCalled();
  expect(mockDb.ballotChoice.createMany).not.toHaveBeenCalled();
  expect(mockDb.electionTally.update).not.toHaveBeenCalled();
  expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
};

describe("casting a ballot online", () => {
  it("locks the election FOR SHARE and marks the voter with a conditional update", async () => {
    await castOnline();
    const [strings, ...values] = mockDb.$queryRaw.mock.calls[0];
    expect((strings as string[]).join("?")).toContain("FOR SHARE");
    expect(values).toEqual(["e1"]);
    expect(voterUpdate().where).toEqual({
      id: "v1",
      electionId: "e1",
      votedAt: null,
      annulledAt: null,
      OR: [{ annulledAt: null }, { revoteAllowed: true }],
      tokenVersion: 1,
      evidenceAt: { gte: sessionStartedAt },
      evidence: { path: ["session"], equals: sessionId },
    });
    expect(voterUpdate().data).toMatchObject({
      votedAt: now,
      channel: "ONLINE",
      castIp: "5.160.12.9",
      castUa: device.userAgent,
      castCountry: "IR",
      castCity: "Tehran",
      castDevice: "Android 13 · Chrome · SM-A525F",
    });
  });

  it("stores a Ballot with no voter, no weight and no time, and a receipt code", async () => {
    const result = await castOnline();
    const data = createdBallot();
    expect(Object.keys(data).sort()).toEqual(["blank", "electionId", "id", "receiptCode"]);
    expect(data).toMatchObject({ electionId: "e1", blank: false, receiptCode: result.receiptCode });
    expect(data.receiptCode).toMatch(new RegExp(`^[${RECEIPT_ALPHABET}]{8}$`));
    expect(data.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(mockDb.ballotChoice.createMany).toHaveBeenCalledWith({
      data: [
        { ballotId: data.id, candidateId: "c2" },
        { ballotId: data.id, candidateId: "c1" },
      ],
    });
  });

  it("seals the ballot link to each inspector, with a check only the sealed nonce reproduces", async () => {
    await castOnline();
    const { sealedBallot, ballotCheck } = voterUpdate().data;
    expect(Object.keys(sealedBallot).sort()).toEqual(["ia", "ib"]);
    const opened = await openSealed<{ ballotId: string; nonce: string }>(
      keyA.privateKeyJwk,
      sealedBallot.ia
    );
    expect(opened.ballotId).toBe(createdBallot().id);
    expect(opened.nonce).toMatch(/^[\w-]{22}$/);
    await expect(openSealed(keyB.privateKeyJwk, sealedBallot.ib)).resolves.toEqual(opened);
    expect(ballotCheck).toBe(
      createHash("sha256").update(`v1|${opened.ballotId}|${opened.nonce}`).digest("hex")
    );
    expect(ballotCheck).toBe(ballotCheckOf("v1", opened.ballotId, opened.nonce));
    expect(ballotCheck).not.toBe(createHash("sha256").update(`v1|${opened.ballotId}|`).digest("hex"));
  });

  it("adds the weight to existing tally rows with update … increment, in a fixed order, never upsert", async () => {
    await castOnline();
    expect(mockDb.electionTally.update.mock.calls.map((c) => c[0])).toEqual([
      { where: { raceId_key: { raceId: "r1", key: "c1" } }, data: { weight: { increment: 3 }, ballots: { increment: 1 } } },
      { where: { raceId_key: { raceId: "r1", key: "c2" } }, data: { weight: { increment: 3 }, ballots: { increment: 1 } } },
      { where: { raceId_key: { raceId: "r2", key: "BLANK" } }, data: { weight: { increment: 3 }, ballots: { increment: 1 } } },
    ]);
    expect(mockDb.electionTally.upsert).not.toHaveBeenCalled();
    expect(mockDb.electionTally.create).not.toHaveBeenCalled();
    expect(mockDb.electionTally.createMany).not.toHaveBeenCalled();
  });

  it("logs BALLOT_CAST with the device, and without the ballot id, the receipt or the choices", async () => {
    const result = await castOnline();
    const log = mockDb.electionAccessLog.create.mock.calls[0][0].data;
    expect(log).toMatchObject({
      electionId: "e1",
      voterId: "v1",
      event: "BALLOT_CAST",
      actorId: null,
      ip: "5.160.12.9",
      meta: { channel: "ONLINE", timeZone: "Asia/Tehran" },
    });
    const text = JSON.stringify(log);
    for (const secret of [createdBallot().id, result.receiptCode, "c1", "c2", "BLANK", "blank"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("on the new link after an annulment with a revote, clears the annulment into the log", async () => {
    const annulledAt = new Date(now.getTime() - hour);
    mockDb.electionVoter.findUnique.mockImplementation(async () => ({
      votedAt: voted ? now : null,
      annulledAt: voted ? null : annulledAt,
      annulledBy: "ia",
      annulReason: "کس دیگری با لینک رأی داد",
      revoteAllowed: !voted,
      tokenVersion: 1,
      evidence: null,
    }));
    await castOnline();
    // Pinned to the annulment read, so the one logged is the one cleared.
    expect(voterUpdate().where).toMatchObject({
      annulledAt,
      OR: [{ annulledAt: null }, { revoteAllowed: true }],
    });
    expect(voterUpdate().data).toMatchObject({
      votedAt: now,
      annulledAt: null,
      annulledBy: null,
      annulReason: null,
      revoteAllowed: false,
    });
    const log = mockDb.electionAccessLog.create.mock.calls[0][0].data;
    expect(log.meta).toMatchObject({
      channel: "ONLINE",
      earlierAnnulment: {
        annulledAt: annulledAt.toISOString(),
        annulledBy: "ia",
        annulReason: "کس دیگری با لینک رأی داد",
      },
    });
  });

  it("leaves the annul fields alone on a first vote", async () => {
    await castOnline();
    expect(voterUpdate().data).not.toHaveProperty("annulledAt");
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data.meta).not.toHaveProperty(
      "earlierAnnulment"
    );
  });

  it("returns only the receipt code and a message", async () => {
    const result = await castOnline();
    expect(Object.keys(result).sort()).toEqual(["message", "receiptCode"]);
    expect(JSON.stringify(result)).not.toContain(createdBallot().id);
  });

  it("is always ONLINE, whatever channel the browser sends", async () => {
    await castOnline({ ...ballot, channel: "PROXY", proxyName: "x" });
    expect(voterUpdate().data.channel).toBe("ONLINE");
    expect(voterUpdate().data).not.toHaveProperty("proxyName");
  });

  it("prints nothing", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      jest.spyOn(console, m).mockImplementation(() => undefined)
    );
    await castOnline();
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });
});

describe("two submits at once", () => {
  it("make exactly one ballot and one increment per choice", async () => {
    const results = await Promise.allSettled([castOnline(), castOnline()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(refused.reason.message).toBe(errorMSG.alreadyVoted);
    expect(mockDb.ballot.create).toHaveBeenCalledTimes(1);
    expect(mockDb.ballotChoice.createMany).toHaveBeenCalledTimes(1);
    expect(mockDb.electionTally.update).toHaveBeenCalledTimes(3);
    expect(mockDb.electionAccessLog.create).toHaveBeenCalledTimes(1);
  });
});

describe("refusals", () => {
  it("without identity evidence from this session", async () => {
    mockDb.electionVoter.updateMany.mockResolvedValue({ count: 0 });
    await expect(castOnline()).rejects.toThrow(errorMSG.identityRequired);
    nothingWritten();
  });

  it("after a vote annulled without a revote", async () => {
    mockDb.electionVoter.updateMany.mockResolvedValue({ count: 0 });
    mockDb.electionVoter.findUnique.mockResolvedValue({
      votedAt: now,
      annulledAt: now,
      revoteAllowed: false,
      tokenVersion: 1,
    });
    await expect(castOnline()).rejects.toThrow(errorMSG.voteAnnulled);
    nothingWritten();
  });

  it("from a link replaced meanwhile", async () => {
    mockDb.electionVoter.updateMany.mockResolvedValue({ count: 0 });
    mockDb.electionVoter.findUnique.mockResolvedValue({
      votedAt: null,
      annulledAt: null,
      revoteAllowed: false,
      tokenVersion: 2,
    });
    await expect(castOnline()).rejects.toThrow(errorMSG.votingLinkInvalid);
  });

  it.each([
    ["closed", { status: "CLOSED" }],
    ["cancelled", { status: "CANCELLED" }],
    ["past closesAt", { closesAt: new Date(now.getTime() - 1) }],
    ["before opensAt", { opensAt: new Date(now.getTime() + hour) }],
  ])("when the election is %s, under the lock", async (_what, change) => {
    mockDb.$queryRaw.mockResolvedValue([{ ...openElection, ...change }]);
    await expect(castOnline()).rejects.toThrow(errorMSG.electionNotAcceptingVotes);
    expect(mockDb.electionVoter.updateMany).not.toHaveBeenCalled();
    nothingWritten();
  });

  it.each([
    ["too many choices", [{ raceId: "r1", blank: false, candidateIds: ["c1", "c2", "c3"] }], errorMSG.ballotTooManyChoices],
    ["a withdrawn candidate", [{ raceId: "r1", blank: false, candidateIds: ["c9"] }], errorMSG.ballotWithdrawnCandidate],
    ["a candidate of another race", [{ raceId: "r1", blank: false, candidateIds: ["c5"] }], errorMSG.ballotInvalidCandidate],
    ["an unknown candidate", [{ raceId: "r1", blank: false, candidateIds: ["zz"] }], errorMSG.ballotInvalidCandidate],
    ["the same candidate twice", [{ raceId: "r1", blank: false, candidateIds: ["c1", "c1"] }], errorMSG.ballotDuplicateChoice],
    ["blank with a choice", [{ raceId: "r1", blank: true, candidateIds: ["c1"] }], errorMSG.ballotBlankWithChoices],
    ["a race left out", [], errorMSG.ballotIncomplete],
    ["a race neither chosen nor blank", [{ raceId: "r1", blank: false, candidateIds: [] }], errorMSG.ballotIncomplete],
    ["an unknown race", [{ raceId: "rX", blank: true, candidateIds: [] }], errorMSG.ballotIncomplete],
  ])("with %s", async (_what, r1Answer, message) => {
    const races = [...r1Answer, { raceId: "r2", blank: true, candidateIds: [] }];
    await expect(castOnline({ races })).rejects.toThrow(message);
    expect(mockDb.electionVoter.updateMany).not.toHaveBeenCalled();
    nothingWritten();
  });
});

describe("blank ballots", () => {
  it("count in each race's BLANK row and make no choices", async () => {
    await castOnline({
      races: [
        { raceId: "r1", blank: true, candidateIds: [] },
        { raceId: "r2", blank: true, candidateIds: [] },
      ],
    });
    expect(createdBallot().blank).toBe(true);
    expect(mockDb.ballotChoice.createMany).not.toHaveBeenCalled();
    expect(mockDb.electionTally.update.mock.calls.map((c) => c[0].where.raceId_key)).toEqual([
      { raceId: "r1", key: "BLANK" },
      { raceId: "r2", key: "BLANK" },
    ]);
  });
});

describe("receipt codes", () => {
  it("are 8 characters of the unambiguous alphabet", () => {
    const codes = Array.from({ length: 200 }, newReceiptCode);
    for (const code of codes) expect(code).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/);
    expect(new Set(codes).size).toBe(200);
  });

  it("are drawn again when one clashes, running the whole transaction again", async () => {
    let first = "";
    mockDb.ballot.create.mockImplementationOnce(async ({ data }) => {
      first = data.receiptCode;
      voted = false; // the transaction rolled back
      throw Object.assign(new Error("Unique constraint failed"), {
        code: "P2002",
        meta: { target: ["receiptCode"] },
      });
    });
    const result = await castOnline();
    expect(mockDb.$transaction).toHaveBeenCalledTimes(2);
    expect(mockDb.ballot.create).toHaveBeenCalledTimes(2);
    expect(result.receiptCode).toBe(mockDb.ballot.create.mock.calls[1][0].data.receiptCode);
    expect(first).toMatch(/^[\w]{8}$/);
  });

  it("do not hide another unique clash", async () => {
    mockDb.ballot.create.mockRejectedValueOnce(
      Object.assign(new Error("other"), { code: "P2002", meta: { target: ["id"] } })
    );
    await expect(castOnline()).rejects.toThrow("other");
    expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
  });
});

describe("planBallot", () => {
  it("orders the tally rows by race and key whatever the order chosen", () => {
    const plan = planBallot(RACES, {
      races: [
        { raceId: "r2", blank: false, candidateIds: ["c5"] },
        { raceId: "r1", blank: false, candidateIds: ["c3", "c1"] },
      ],
    });
    expect(plan.tallies).toEqual([
      { raceId: "r1", key: "c1" },
      { raceId: "r1", key: "c3" },
      { raceId: "r2", key: "c5" },
    ]);
    expect(plan.blank).toBe(false);
  });
});

describe("the shared cast", () => {
  it("refuses a channel that does not match what came with it", async () => {
    await expect(
      castBallot({ voter, channel: "PROXY", ballot, device, online: { tokenVersion: 1, sessionStartedAt, sessionId } }, now)
    ).rejects.toThrow(errorMSG.ballotNotSaved);
    await expect(castBallot({ voter, channel: "ONLINE", ballot, device }, now)).rejects.toThrow(
      errorMSG.ballotNotSaved
    );
    expect(mockDb.$transaction).not.toHaveBeenCalled();
  });
});
