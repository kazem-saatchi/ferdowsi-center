import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import { verifyToken } from "@/utils/auth";
import { ballotCheckOf, castBallot } from "@/server/elections/voting";
import { annulVote, ballotTallies, restoreVote } from "@/server/elections/annul";
import { decryptToken, hashToken } from "@/server/elections/tokens";
import { generateInspectorKeyPair, InspectorKeyPair } from "@/lib/election/sealOpen";
import { browserBallotCheck, openBallotRef } from "@/lib/election/inspectorOpen";
import { Prisma } from "@prisma/client";
import annulVoteAction from "@/app/api/actions/election/annulVote";
import restoreVoteAction from "@/app/api/actions/election/restoreVote";
import openEvidenceAction from "@/app/api/actions/election/openEvidence";
import { errorMSG, successMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));
jest.mock("@/utils/auth", () => ({ verifyToken: jest.fn() }));
jest.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined }) }));

const mockDb = db as unknown as DbMock;
const mockVerify = verifyToken as jest.MockedFunction<typeof verifyToken>;
const hour = 3600_000;
const now = new Date("2027-01-06T09:00:00Z");
const later = new Date(now.getTime() + hour);

const election = (status = "OPEN") => ({
  id: "e1",
  status,
  opensAt: new Date(now.getTime() - 24 * hour),
  closesAt: new Date(now.getTime() + 24 * hour),
});

const RACES = [
  {
    id: "r1",
    title: "هیئت مدیره",
    maxChoices: 2,
    candidates: [
      { id: "c1", withdrawn: false },
      { id: "c2", withdrawn: false },
      { id: "c3", withdrawn: false },
    ],
  },
  { id: "r2", title: "بازرس", maxChoices: 1, candidates: [{ id: "c5", withdrawn: false }] },
];
const RACE_OF: Record<string, string> = { c1: "r1", c2: "r1", c3: "r1", c5: "r2" };

const BALLOTS = {
  full: {
    races: [
      { raceId: "r1", blank: false, candidateIds: ["c2", "c1"] },
      { raceId: "r2", blank: false, candidateIds: ["c5"] },
    ],
  },
  partial: {
    races: [
      { raceId: "r1", blank: false, candidateIds: ["c3"] },
      { raceId: "r2", blank: true, candidateIds: [] },
    ],
  },
  blank: {
    races: [
      { raceId: "r1", blank: true, candidateIds: [] },
      { raceId: "r2", blank: true, candidateIds: [] },
    ],
  },
};

const actor = { id: "p-insp", firstName: "مهناز", lastName: "کریمی" };
const inspector = { id: "ia", electionId: "e1" };

let keyA: InspectorKeyPair;
let keyB: InspectorKeyPair;
/** The tally rows, changed by the update mock like Postgres would. */
let tally: Map<string, { weight: number; ballots: number }>;

beforeAll(async () => {
  keyA = await generateInspectorKeyPair();
  keyB = await generateInspectorKeyPair();
});

beforeEach(() => {
  jest.clearAllMocks();
  process.env.ELECTION_TOKEN_KEY = randomBytes(32).toString("base64");
  tally = new Map();
  mockDb.$queryRaw.mockImplementation(async () => [election()]);
  mockDb.electionInspector.findMany.mockResolvedValue([
    { id: "ia", publicKey: keyA.publicKeyJwk },
    { id: "ib", publicKey: keyB.publicKeyJwk },
  ]);
  mockDb.electionRace.findMany.mockResolvedValue(RACES);
  mockDb.electionVoter.updateMany.mockResolvedValue({ count: 1 });
  mockDb.electionVoter.findUnique.mockResolvedValue(null);
  mockDb.ballot.create.mockImplementation(async ({ data }) => ({ id: data.id }));
  mockDb.ballot.updateMany.mockResolvedValue({ count: 1 });
  mockDb.ballotChoice.createMany.mockResolvedValue({ count: 1 });
  mockDb.electionTally.update.mockImplementation(async ({ where, data }) => {
    const key = `${where.raceId_key.raceId}|${where.raceId_key.key}`;
    const row = tally.get(key) ?? { weight: 0, ballots: 0 };
    const step = (op: { increment?: number; decrement?: number }) =>
      (op.increment ?? 0) - (op.decrement ?? 0);
    tally.set(key, { weight: row.weight + step(data.weight), ballots: row.ballots + step(data.ballots) });
    return {};
  });
  mockDb.electionAccessLog.create.mockResolvedValue({});
  mockDb.electionAccessLog.findFirst.mockResolvedValue(null);
});

afterAll(() => {
  delete process.env.ELECTION_TOKEN_KEY;
});

interface Cast {
  voterId: string;
  weight: number;
  ballotId: string;
  sealedBallot: Record<string, string>;
  ballotCheck: string;
  choices: { candidateId: string }[];
}

/** Casts a real ballot through castBallot and keeps what it wrote. */
async function cast(voterId: string, weight: number, ballot: object): Promise<Cast> {
  const before = mockDb.electionVoter.updateMany.mock.calls.length;
  const ballotsBefore = mockDb.ballot.create.mock.calls.length;
  const choicesBefore = mockDb.ballotChoice.createMany.mock.calls.length;
  await castBallot(
    {
      voter: { id: voterId, electionId: "e1", weight },
      channel: "IN_PERSON",
      ballot: ballot as never,
      device: null,
      office: {
        actor: { id: "staff", firstName: "سمیرا", lastName: "احمدی" },
        evidence: {
          kind: "IN_PERSON",
          documentType: "SMART_ID",
          documentNumber: "0012345678",
          seenAt: now.toISOString(),
          staffId: "staff",
          staffName: "سمیرا احمدی",
        },
      },
    },
    now
  );
  const update = mockDb.electionVoter.updateMany.mock.calls[before][0].data;
  const created = mockDb.ballot.create.mock.calls[ballotsBefore][0].data;
  const choiceCall = mockDb.ballotChoice.createMany.mock.calls[choicesBefore];
  return {
    voterId,
    weight,
    ballotId: created.id,
    sealedBallot: update.sealedBallot,
    ballotCheck: update.ballotCheck,
    choices: choiceCall && choiceCall[0].data[0]?.ballotId === created.id ? choiceCall[0].data : [],
  };
}

function voterRow(c: Cast, over: Record<string, unknown> = {}) {
  return {
    id: c.voterId,
    electionId: "e1",
    personName: "فرهاد زمانی",
    weight: c.weight,
    votedAt: now,
    channel: "ONLINE",
    castIp: "5.160.12.9",
    castUa: "UA",
    castCountry: "IR",
    castCity: "Tehran",
    castDevice: "Android 13 · Chrome",
    proxyPersonId: null,
    proxyName: null,
    proxyDocInfo: null,
    evidence: { ia: "v1.sealed-a", ib: "v1.sealed-b" },
    evidenceAt: now,
    lastSentAt: now,
    firstOpenedAt: now,
    tokenVersion: 1,
    sealedBallot: c.sealedBallot,
    ballotCheck: c.ballotCheck,
    annulledAt: null,
    annulledBy: null,
    annulReason: null,
    revoteAllowed: false,
    ...over,
  };
}

function ballotRow(c: Cast, over: Record<string, unknown> = {}) {
  return {
    id: c.ballotId,
    electionId: "e1",
    annulled: false,
    choices: c.choices.map((x) => ({
      candidateId: x.candidateId,
      candidate: { raceId: RACE_OF[x.candidateId] },
    })),
    ...over,
  };
}

/** The ballot id and nonce, opened from the inspector's copy as their browser
 *  does it. */
async function refOf(c: Cast, key = keyA, id = "ia") {
  const opened = await openBallotRef(key.privateKeyJwk, c.sealedBallot[id], c.voterId, c.ballotCheck);
  if (!opened.ok) throw new Error(`could not open: ${opened.reason}`);
  return opened.ref;
}

const REASON = "شواهد هویت با کارت ملی مالک جور نیست";

async function annul(c: Cast, over: Partial<Parameters<typeof annulVote>[0]> = {}, at = later) {
  const ref = await refOf(c);
  return annulVote(
    { electionId: "e1", voterId: c.voterId, ...ref, reason: REASON, revoteAllowed: false, ...over },
    inspector,
    actor,
    at
  );
}

const snapshot = () => JSON.stringify(Array.from(tally.entries()).sort());
const nonZero = () =>
  Array.from(tally.entries())
    .filter(([, v]) => v.weight !== 0 || v.ballots !== 0)
    .map(([k]) => k);
const logged = (event: string) =>
  mockDb.electionAccessLog.create.mock.calls.map((c) => c[0].data).filter((d) => d.event === event);

describe("the browser side of the ballot link", () => {
  it("opens the server's seal with the inspector's key and checks it like the server", async () => {
    const c = await cast("v1", 3, BALLOTS.full);
    const ref = await refOf(c);
    expect(ref.ballotId).toBe(c.ballotId);
    expect(await browserBallotCheck("v1", ref.ballotId, ref.nonce)).toBe(
      ballotCheckOf("v1", ref.ballotId, ref.nonce)
    );
    // The other inspector's key opens only their own copy.
    expect((await openBallotRef(keyB.privateKeyJwk, c.sealedBallot.ia, "v1", c.ballotCheck)).ok).toBe(false);
    expect((await openBallotRef(keyB.privateKeyJwk, c.sealedBallot.ib, "v1", c.ballotCheck)).ok).toBe(true);
  });

  it("refuses a copy that does not match the voter's ballotCheck", async () => {
    const a = await cast("v1", 3, BALLOTS.full);
    const b = await cast("v2", 1, BALLOTS.blank);
    const result = await openBallotRef(keyA.privateKeyJwk, b.sealedBallot.ia, "v1", a.ballotCheck);
    expect(result).toEqual({ ok: false, reason: "MISMATCH" });
  });
});

describe("annulling a vote", () => {
  it.each(Object.keys(BALLOTS) as (keyof typeof BALLOTS)[])(
    "takes off exactly what the cast added: a %s ballot",
    async (kind) => {
      const empty = snapshot();
      const c = await cast("v1", 3, BALLOTS[kind]);
      const added = nonZero();
      expect(added.length).toBeGreaterThan(0);
      // Each race on the cast: its candidates, or its BLANK row.
      const expectedKeys = ballotTallies(
        ["r1", "r2"],
        c.choices.map((x) => ({ candidateId: x.candidateId, raceId: RACE_OF[x.candidateId] }))
      ).map((t) => `${t.raceId}|${t.key}`);
      expect(added.sort()).toEqual([...expectedKeys].sort());
      for (const key of added) expect(tally.get(key)).toEqual({ weight: 3, ballots: 1 });

      mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c));
      mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c));
      await expect(annul(c)).resolves.toEqual({ message: successMSG.voteAnnulled });

      expect(nonZero()).toEqual([]);
      expect(snapshot()).not.toBe(empty); // the rows exist, back at 0
      const decrements = mockDb.electionTally.update.mock.calls
        .map((call) => call[0])
        .filter((u) => u.data.weight.decrement !== undefined);
      expect(decrements.map((u) => u.data)).toEqual(
        expectedKeys.map(() => ({ weight: { decrement: 3 }, ballots: { decrement: 1 } }))
      );
    }
  );

  it("locks the election, flags the ballot and records who annulled and why", async () => {
    const c = await cast("v1", 2, BALLOTS.full);
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c));
    mockDb.$queryRaw.mockClear();
    await annul(c);

    const [strings] = mockDb.$queryRaw.mock.calls[0];
    expect((strings as string[]).join("?")).toContain("FOR SHARE");
    expect(mockDb.ballot.updateMany).toHaveBeenCalledWith({
      where: { id: c.ballotId, annulled: false },
      data: { annulled: true },
    });
    const update = mockDb.electionVoter.updateMany.mock.calls.at(-1)![0];
    expect(update.where).toMatchObject({ id: "v1", annulledAt: null, ballotCheck: c.ballotCheck });
    expect(update.data).toEqual({
      annulledAt: later,
      annulledBy: "ia",
      annulReason: REASON,
      revoteAllowed: false,
    });
  });

  it("logs VOTE_ANNULLED with the inspector and the reason, and no ballot id, nonce or choice", async () => {
    const c = await cast("v1", 2, BALLOTS.full);
    const ref = await refOf(c);
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c));
    await annul(c);
    const [row] = logged("VOTE_ANNULLED");
    expect(row).toMatchObject({
      electionId: "e1",
      voterId: "v1",
      actorId: "p-insp",
      meta: { actorName: "مهناز کریمی", inspectorId: "ia", reason: REASON, revoteAllowed: false },
    });
    const text = JSON.stringify(row);
    for (const secret of [ref.ballotId, ref.nonce, "c1", "c2", "c5", "BLANK", "receipt"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("refuses another voter's ballot id and nonce (a crafted request)", async () => {
    const mine = await cast("v1", 3, BALLOTS.full);
    const other = await cast("v2", 1, BALLOTS.blank);
    const theirs = await openBallotRef(keyA.privateKeyJwk, other.sealedBallot.ia, "v2", other.ballotCheck);
    if (!theirs.ok) throw new Error("setup");
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(mine));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(other));
    const before = snapshot();
    mockDb.electionVoter.updateMany.mockClear();
    await expect(
      annulVote(
        { electionId: "e1", voterId: "v1", ...theirs.ref, reason: REASON, revoteAllowed: false },
        inspector,
        actor,
        later
      )
    ).rejects.toThrow(errorMSG.ballotCheckMismatch);
    expect(snapshot()).toBe(before);
    expect(mockDb.electionVoter.updateMany).not.toHaveBeenCalled();
    expect(mockDb.ballot.updateMany).not.toHaveBeenCalled();
    expect(logged("VOTE_ANNULLED")).toEqual([]);
  });

  it("refuses the right ballot id with a made-up nonce", async () => {
    const c = await cast("v1", 3, BALLOTS.full);
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c));
    await expect(
      annul(c, { nonce: "made-up-nonce" })
    ).rejects.toThrow(errorMSG.ballotCheckMismatch);
  });

  it("refuses to annul twice", async () => {
    const c = await cast("v1", 3, BALLOTS.full);
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c, { annulledAt: now }));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c));
    await expect(annul(c)).rejects.toThrow(errorMSG.voteAlreadyAnnulled);

    // The ballot already flagged, the voter row not (yet): refused too.
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c, { annulled: true }));
    await expect(annul(c)).rejects.toThrow(errorMSG.voteAlreadyAnnulled);

    // Two at once: the second's conditional update matches nothing.
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c));
    mockDb.electionVoter.updateMany.mockResolvedValueOnce({ count: 0 });
    const before = snapshot();
    await expect(annul(c)).rejects.toThrow(errorMSG.annulChanged);
    expect(snapshot()).toBe(before);
  });

  it.each(["CLOSED", "PUBLISHED", "CANCELLED", "DRAFT"])("refuses when the election is %s", async (status) => {
    const c = await cast("v1", 3, BALLOTS.full);
    const before = snapshot();
    mockDb.$queryRaw.mockImplementation(async () => [election(status)]);
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c));
    mockDb.electionVoter.updateMany.mockClear();
    await expect(annul(c)).rejects.toThrow(errorMSG.annulNotAllowed);
    expect(mockDb.ballot.updateMany).not.toHaveBeenCalled();
    expect(mockDb.electionVoter.updateMany).not.toHaveBeenCalled();
    expect(snapshot()).toBe(before);
    expect(logged("VOTE_ANNULLED")).toEqual([]);
  });

  it("is allowed while OPEN past the closing time, but not with a revote", async () => {
    const c = await cast("v1", 3, BALLOTS.full);
    mockDb.$queryRaw.mockImplementation(async () => [
      { ...election("OPEN"), closesAt: new Date(later.getTime() - 1) },
    ]);
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c));
    await expect(annul(c, { revoteAllowed: true })).rejects.toThrow(errorMSG.revoteOnlyWhileVoting);
    await expect(annul(c)).resolves.toEqual({ message: successMSG.voteAnnulled });
  });

  it("refuses a voter of another election, or one who has not voted", async () => {
    const c = await cast("v1", 3, BALLOTS.full);
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c, { electionId: "e2" }));
    await expect(annul(c)).rejects.toThrow(errorMSG.voterNotFound);
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c, { votedAt: null }));
    await expect(annul(c)).rejects.toThrow(errorMSG.voterHasNoVote);
  });

  it("refuses an inspector of another election", async () => {
    const c = await cast("v1", 3, BALLOTS.full);
    const ref = await refOf(c);
    await expect(
      annulVote(
        { electionId: "e1", voterId: "v1", ...ref, reason: REASON, revoteAllowed: false },
        { id: "ix", electionId: "e2" },
        actor
      )
    ).rejects.toThrow(errorMSG.notElectionInspector);
  });

  it("needs a reason of at least 10 characters", async () => {
    const c = await cast("v1", 3, BALLOTS.full);
    await expect(annul(c, { reason: "کوتاه" })).rejects.toThrow(errorMSG.annulReasonTooShort);
  });

  describe("with a revote allowed", () => {
    it("moves the vote and the evidence into the log, clears them and issues a new link", async () => {
      const c = await cast("v1", 3, BALLOTS.full);
      const ref = await refOf(c);
      const row = voterRow(c, { tokenVersion: 2 });
      mockDb.electionVoter.findUnique.mockResolvedValue(row);
      mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c));
      await expect(annul(c, { revoteAllowed: true })).resolves.toEqual({
        message: successMSG.voteAnnulledRevote,
      });

      const { where, data } = mockDb.electionVoter.updateMany.mock.calls.at(-1)![0];
      expect(where).toMatchObject({ id: "v1", tokenVersion: 2, annulledAt: null });
      expect(data).toMatchObject({
        annulledAt: later,
        annulledBy: "ia",
        revoteAllowed: true,
        votedAt: null,
        channel: null,
        castIp: null,
        castUa: null,
        castCountry: null,
        castCity: null,
        castDevice: null,
        evidence: Prisma.DbNull,
        evidenceAt: null,
        tokenVersion: 3,
        lastSentAt: null,
        firstOpenedAt: null,
      });
      // A real new link: the cipher opens to a token whose hash is stored.
      const token = decryptToken(data.tokenCipher);
      expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
      expect(data.tokenHash).toBe(hashToken(token));
      // The ballot link stays for a restore, until a new vote replaces it.
      expect(data).not.toHaveProperty("sealedBallot");
      expect(data).not.toHaveProperty("ballotCheck");

      const [log] = logged("VOTE_ANNULLED");
      expect(log.meta).toMatchObject({
        revoteAllowed: true,
        tokenVersion: 3,
        moved: {
          votedAt: now.toISOString(),
          channel: "ONLINE",
          castIp: "5.160.12.9",
          evidence: { ia: "v1.sealed-a", ib: "v1.sealed-b" },
          evidenceAt: now.toISOString(),
          tokenVersion: 2,
        },
      });
      // Sealed copies only: nothing of the ballot in the clear.
      const text = JSON.stringify(log);
      expect(text).not.toContain(ref.ballotId);
      expect(text).not.toContain(ref.nonce);
      expect(nonZero()).toEqual([]);
    });
  });
});

describe("restoring an annulled vote", () => {
  async function annulled(kind: keyof typeof BALLOTS, over: Record<string, unknown> = {}) {
    const c = await cast("v1", 3, BALLOTS[kind]);
    const afterCast = snapshot();
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c));
    await annul(c);
    mockDb.electionVoter.findUnique.mockResolvedValue(
      voterRow(c, { annulledAt: later, annulledBy: "ia", annulReason: REASON, ...over })
    );
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c, { annulled: true }));
    return { c, afterCast };
  }

  const restore = async (c: Cast, at = later) =>
    restoreVote({ electionId: "e1", voterId: c.voterId, ...(await refOf(c)) }, inspector, actor, at);

  it.each(Object.keys(BALLOTS) as (keyof typeof BALLOTS)[])(
    "puts the tally back as the cast left it: a %s ballot",
    async (kind) => {
      const { c, afterCast } = await annulled(kind);
      await expect(restore(c)).resolves.toEqual({ message: successMSG.voteRestored });
      expect(snapshot()).toBe(afterCast);
      expect(mockDb.ballot.updateMany).toHaveBeenLastCalledWith({
        where: { id: c.ballotId, annulled: true },
        data: { annulled: false },
      });
      const { data } = mockDb.electionVoter.updateMany.mock.calls.at(-1)![0];
      expect(data).toEqual({ annulledAt: null, annulledBy: null, annulReason: null, revoteAllowed: false });
      const [log] = logged("VOTE_RESTORED");
      expect(log.meta).toMatchObject({ inspectorId: "ia", annulReason: REASON, linkCancelled: false });
    }
  );

  it("refuses a row of the older shape, annulled and voted again on the new link", async () => {
    const { c } = await annulled("full", { revoteAllowed: true, votedAt: later });
    const before = snapshot();
    await expect(restore(c)).rejects.toThrow(errorMSG.revoteAlreadyUsed);
    expect(snapshot()).toBe(before);
  });

  it.each(["CLOSED", "PUBLISHED", "CANCELLED"])("refuses when the election is %s", async (status) => {
    const { c } = await annulled("full");
    const before = snapshot();
    mockDb.$queryRaw.mockImplementation(async () => [election(status)]);
    mockDb.ballot.updateMany.mockClear();
    await expect(restore(c)).rejects.toThrow(errorMSG.annulNotAllowed);
    expect(mockDb.ballot.updateMany).not.toHaveBeenCalled();
    expect(snapshot()).toBe(before);
    expect(logged("VOTE_RESTORED")).toEqual([]);
  });

  it("refuses a vote that is not annulled, and another voter's ballot", async () => {
    const { c } = await annulled("full");
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c));
    await expect(restore(c)).rejects.toThrow(errorMSG.voteNotAnnulled);

    const other = await cast("v2", 1, BALLOTS.blank);
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c, { annulledAt: later }));
    await expect(
      restoreVote({ electionId: "e1", voterId: "v1", ...(await refOf(other)) }, inspector, actor)
    ).rejects.toThrow(errorMSG.ballotCheckMismatch);
  });

  it("after an unused revote, brings the vote back from the log and cancels the new link", async () => {
    const c = await cast("v1", 3, BALLOTS.partial);
    const afterCast = snapshot();
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c));
    await annul(c, { revoteAllowed: true });
    const moved = logged("VOTE_ANNULLED")[0].meta.moved;
    mockDb.electionAccessLog.findFirst.mockResolvedValue({ meta: logged("VOTE_ANNULLED")[0].meta });
    // The owner opened the new link and entered the identity step again, but
    // has not voted.
    mockDb.electionVoter.findUnique.mockResolvedValue(
      voterRow(c, {
        annulledAt: later,
        annulReason: REASON,
        revoteAllowed: true,
        votedAt: null,
        channel: null,
        evidence: { ia: "v1.new-a", ib: "v1.new-b" },
        evidenceAt: later,
        tokenVersion: 2,
      })
    );
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c, { annulled: true }));

    await restore(c);
    expect(snapshot()).toBe(afterCast);
    const { where, data } = mockDb.electionVoter.updateMany.mock.calls.at(-1)![0];
    expect(where).toMatchObject({ id: "v1", votedAt: null, tokenVersion: 2 });
    expect(data).toMatchObject({
      annulledAt: null,
      revoteAllowed: false,
      votedAt: now,
      channel: "ONLINE",
      castIp: "5.160.12.9",
      evidence: moved.evidence,
      evidenceAt: now,
      lastSentAt: now,
      tokenVersion: 3,
    });
    expect(data.tokenHash).toBe(hashToken(decryptToken(data.tokenCipher)));
    const [log] = logged("VOTE_RESTORED");
    expect(log.meta).toMatchObject({
      linkCancelled: true,
      tokenVersion: 3,
      sealedPrevious: { ia: "v1.new-a", ib: "v1.new-b" },
    });
  });
});

describe("a revote, annulled again", () => {
  /** The voter row after `c` was annulled with a revote, before a new vote. */
  const pending = (c: Cast) =>
    voterRow(c, {
      annulledAt: later,
      annulledBy: "ia",
      annulReason: REASON,
      revoteAllowed: true,
      votedAt: null,
      channel: null,
      evidence: null,
      evidenceAt: null,
      tokenVersion: 2,
    });

  /** Annul → revote: returns the first and the second cast. */
  async function revoted() {
    const first = await cast("v1", 3, BALLOTS.full);
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(first));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(first));
    await annul(first, { revoteAllowed: true });
    expect(nonZero()).toEqual([]);

    // The owner votes again (at the office here; online is the same cast).
    mockDb.electionVoter.findUnique.mockResolvedValue(pending(first));
    const second = await cast("v1", 3, BALLOTS.partial);
    return { first, second };
  }

  it("the new vote clears the annulment from the row, counts once, and keeps the first in the log", async () => {
    const { second } = await revoted();
    const { where, data } = mockDb.electionVoter.updateMany.mock.calls.at(-1)![0];
    expect(where).toMatchObject({ annulledAt: later, votedAt: null });
    expect(data).toMatchObject({
      annulledAt: null,
      annulledBy: null,
      annulReason: null,
      revoteAllowed: false,
      ballotCheck: second.ballotCheck,
    });
    const cast = logged("BALLOT_CAST").at(-1)!;
    expect(cast.meta.earlierAnnulment).toEqual({
      annulledAt: later.toISOString(),
      annulledBy: "ia",
      annulReason: REASON,
    });
    // Only the second ballot is on the tally, once.
    for (const key of nonZero()) expect(tally.get(key)).toEqual({ weight: 3, ballots: 1 });
    expect(nonZero().sort()).toEqual(["r1|c3", "r2|BLANK"]);
  });

  it("can be annulled like any vote, taking exactly the second ballot off", async () => {
    const { first, second } = await revoted();
    const voted = voterRow(second, { votedAt: later, tokenVersion: 2 });
    mockDb.electionVoter.findUnique.mockResolvedValue(voted);
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(second));
    await expect(annul(second, {}, new Date(later.getTime() + hour))).resolves.toEqual({
      message: successMSG.voteAnnulled,
    });
    expect(nonZero()).toEqual([]);
    // Both ballots flagged; the first was never unflagged.
    const flags = mockDb.ballot.updateMany.mock.calls.map((c) => c[0]);
    expect(flags).toEqual([
      { where: { id: first.ballotId, annulled: false }, data: { annulled: true } },
      { where: { id: second.ballotId, annulled: false }, data: { annulled: true } },
    ]);
    expect(logged("VOTE_ANNULLED")).toHaveLength(2);
  });

  it("the second annulment can be restored, putting back exactly the second ballot", async () => {
    const { second } = await revoted();
    const afterRevote = snapshot();
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(second, { votedAt: later, tokenVersion: 2 }));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(second));
    await annul(second);
    mockDb.electionVoter.findUnique.mockResolvedValue(
      voterRow(second, { votedAt: later, tokenVersion: 2, annulledAt: later, annulReason: REASON })
    );
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(second, { annulled: true }));
    await restoreVote(
      { electionId: "e1", voterId: "v1", ...(await refOf(second)) },
      inspector,
      actor,
      later
    );
    expect(snapshot()).toBe(afterRevote);
  });

  it("never restores the first annulment once the revote was used", async () => {
    const { first, second } = await revoted();
    const before = snapshot();
    const ballotUpdates = mockDb.ballot.updateMany.mock.calls.length;
    const restoreFirst = async () =>
      restoreVote({ electionId: "e1", voterId: "v1", ...(await refOf(first)) }, inspector, actor, later);

    // After the revote: the row is a plain vote, nothing to restore.
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(second, { votedAt: later, tokenVersion: 2 }));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(first, { annulled: true }));
    await expect(restoreFirst()).rejects.toThrow(errorMSG.voteNotAnnulled);

    // After the second annulment: the row's ballot link is the second one.
    mockDb.electionVoter.findUnique.mockResolvedValue(
      voterRow(second, { votedAt: later, tokenVersion: 2, annulledAt: later, annulReason: REASON })
    );
    await expect(restoreFirst()).rejects.toThrow(errorMSG.ballotCheckMismatch);

    expect(snapshot()).toBe(before);
    expect(mockDb.ballot.updateMany.mock.calls.length).toBe(ballotUpdates);
  });
});

describe("who may annul, restore or open evidence", () => {
  function signInAsAdmin() {
    mockVerify.mockResolvedValue({
      success: true,
      message: "ok",
      person: { id: "p-admin", role: "ADMIN", firstName: "کیوان", lastName: "مرادی" } as never,
    });
    // An admin who is not an inspector of the election.
    mockDb.electionInspector.findUnique.mockResolvedValue(null);
  }

  it("refuses an admin account even with a valid payload from a real key file", async () => {
    const c = await cast("v1", 3, BALLOTS.full);
    const ref = await refOf(c);
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c, { annulledAt: later }));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c));
    signInAsAdmin();
    const before = snapshot();
    mockDb.electionVoter.updateMany.mockClear();

    const payload = { electionId: "e1", voterId: "v1", ...ref };
    expect(await annulVoteAction({ ...payload, reason: REASON, revoteAllowed: true })).toEqual({
      success: false,
      message: errorMSG.notElectionInspector,
    });
    expect(await restoreVoteAction(payload)).toEqual({
      success: false,
      message: errorMSG.notElectionInspector,
    });
    expect(await openEvidenceAction({ electionId: "e1", voterId: "v1" })).toEqual({
      success: false,
      message: errorMSG.notElectionInspector,
    });
    expect(snapshot()).toBe(before);
    expect(mockDb.electionVoter.updateMany).not.toHaveBeenCalled();
    expect(mockDb.ballot.updateMany).not.toHaveBeenCalled();
    for (const event of ["VOTE_ANNULLED", "VOTE_RESTORED", "EVIDENCE_OPENED"]) {
      expect(logged(event)).toEqual([]);
    }
  });

  it("lets the inspector of the election through the action", async () => {
    const c = await cast("v1", 3, BALLOTS.full);
    const ref = await refOf(c);
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow(c));
    mockDb.ballot.findUnique.mockResolvedValue(ballotRow(c));
    mockVerify.mockResolvedValue({
      success: true,
      message: "ok",
      person: { id: "p-insp", role: "USER", firstName: "مهناز", lastName: "کریمی" } as never,
    });
    mockDb.electionInspector.findUnique.mockResolvedValue({ id: "ia", electionId: "e1", personId: "p-insp" });
    const result = await annulVoteAction({
      electionId: "e1",
      voterId: "v1",
      ...ref,
      reason: REASON,
      revoteAllowed: false,
    });
    expect(result).toEqual({
      success: true,
      message: successMSG.actionSucceeded,
      data: { message: successMSG.voteAnnulled },
    });
  });
});
