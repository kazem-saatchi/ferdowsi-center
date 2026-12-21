import { db } from "@/lib/db";
import { castOfficeVote } from "@/server/elections/officeVotes";
import { generateInspectorKeyPair, InspectorKeyPair, openSealed } from "@/lib/election/sealOpen";
import { parseProxyDoc } from "@/lib/election/proxyDoc";
import type { OfficeVoteData } from "@/schema/electionSchema";
import type { RequestDevice } from "@/server/elections/device";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));
jest.mock("@/utils/hashPassword", () => ({
  hashPassword: jest.fn(async (p: string) => `hash:${p}`),
  comparePassword: jest.fn(async (p: string, h: string) => h === `hash:${p}`),
}));

const mockDb = db as unknown as DbMock;
const hour = 3600_000;
const now = new Date("2027-01-07T07:05:00Z");
const staff = { id: "admin-1", firstName: "سمیرا", lastName: "احمدی" };
const officePc: RequestDevice = {
  ip: "10.0.0.5",
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36",
  acceptLanguage: "fa-IR",
  country: "IR",
  city: "Tehran",
  model: null,
  platform: null,
  platformVersion: null,
};

const ballot = { races: [{ raceId: "r1", blank: false, candidateIds: ["c1"] }] };
const document = { seen: true as const, type: "SMART_ID" as const, number: "۰۰۱۲۳۵۴۴۷۱۸" };
const inPerson: OfficeVoteData = { channel: "IN_PERSON", voterId: "v1", document, ballot };
const proxyDoc = {
  number: "۱۴۰۵۱۲۰۸۸۷۳۱",
  date: "۱۲ دی ۱۴۰۵",
  notaryOffice: "دفتر اسناد رسمی ۲۴۱ تهران",
  archived: true as const,
};
const byProxy: OfficeVoteData = {
  channel: "PROXY",
  voterId: "v1",
  representativeId: "rep1",
  document: { seen: true, type: "OLD_ID", number: "۰۰۶۹۸۲۱۴۵۳" },
  proxyDoc,
  ballot,
};

let keyA: InspectorKeyPair;
let keyB: InspectorKeyPair;

beforeAll(async () => {
  keyA = await generateInspectorKeyPair();
  keyB = await generateInspectorKeyPair();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.$queryRaw.mockImplementation(async () => [
    {
      id: "e1",
      status: "OPEN",
      opensAt: new Date(now.getTime() - hour),
      closesAt: new Date(now.getTime() + hour),
    },
  ]);
  mockDb.electionInspector.findMany.mockResolvedValue([
    { id: "ia", publicKey: keyA.publicKeyJwk },
    { id: "ib", publicKey: keyB.publicKeyJwk },
  ]);
  mockDb.electionRace.findMany.mockResolvedValue([
    { id: "r1", title: "هیئت مدیره", maxChoices: 1, candidates: [{ id: "c1", withdrawn: false }] },
  ]);
  mockDb.electionVoter.findUnique.mockImplementation(async ({ where, select }) =>
    select?.personId
      ? { id: where.id, electionId: "e1", personId: "owner-1", weight: 2 }
      : { evidence: null, votedAt: null, annulledAt: null, revoteAllowed: false, tokenVersion: 1 }
  );
  mockDb.electionVoter.updateMany.mockResolvedValue({ count: 1 });
  mockDb.person.findUnique.mockImplementation(async ({ where }) =>
    where.id === "rep1" ? { id: "rep1", firstName: "امید", lastName: "کاویانی" } : null
  );
  mockDb.person.create.mockResolvedValue({});
  mockDb.ballot.create.mockImplementation(async ({ data }) => ({ id: data.id }));
  mockDb.ballotChoice.createMany.mockResolvedValue({ count: 1 });
  mockDb.electionTally.update.mockResolvedValue({});
  mockDb.electionAccessLog.create.mockResolvedValue({});
});

const voterUpdate = () => mockDb.electionVoter.updateMany.mock.calls[0][0];
const logged = () => mockDb.electionAccessLog.create.mock.calls[0][0].data;
const nothingCast = () => {
  expect(mockDb.$transaction).not.toHaveBeenCalled();
  expect(mockDb.electionVoter.updateMany).not.toHaveBeenCalled();
  expect(mockDb.ballot.create).not.toHaveBeenCalled();
};

describe("an in-person vote", () => {
  it("uses the shared cast with channel IN_PERSON and the staff member as actor", async () => {
    const result = await castOfficeVote(inPerson, staff, officePc, now);
    expect(result.receiptCode).toMatch(/^[2-9A-Z]{8}$/);
    expect(voterUpdate().where).toEqual({
      id: "v1",
      electionId: "e1",
      votedAt: null,
      annulledAt: null,
      OR: [{ annulledAt: null }, { revoteAllowed: true }],
    });
    expect(voterUpdate().data).toMatchObject({
      votedAt: now,
      channel: "IN_PERSON",
      evidenceAt: now,
      castIp: null,
      castUa: null,
      castDevice: null,
    });
    expect(logged()).toMatchObject({
      event: "BALLOT_CAST",
      voterId: "v1",
      actorId: "admin-1",
      ip: "10.0.0.5",
      meta: { channel: "IN_PERSON", actorName: "سمیرا احمدی" },
    });
    expect(mockDb.electionTally.update).toHaveBeenCalledWith({
      where: { raceId_key: { raceId: "r1", key: "c1" } },
      data: { weight: { increment: 2 }, ballots: { increment: 1 } },
    });
  });

  it("seals the document type and number to each inspector, never storing them in the clear", async () => {
    await castOfficeVote(inPerson, staff, officePc, now);
    const { evidence } = voterUpdate().data;
    expect(Object.keys(evidence).sort()).toEqual(["ia", "ib"]);
    await expect(openSealed(keyB.privateKeyJwk, evidence.ib)).resolves.toEqual({
      kind: "IN_PERSON",
      documentType: "SMART_ID",
      documentNumber: "۰۰۱۲۳۵۴۴۷۱۸",
      seenAt: now.toISOString(),
      staffId: "admin-1",
      staffName: "سمیرا احمدی",
    });
    const clear = JSON.stringify([
      mockDb.electionVoter.updateMany.mock.calls,
      mockDb.electionAccessLog.create.mock.calls,
    ]);
    expect(clear).not.toContain("۰۰۱۲۳۵۴۴۷۱۸");
  });

  it("keeps earlier online evidence, still sealed, in the log", async () => {
    mockDb.electionVoter.findUnique.mockImplementation(async ({ select }) =>
      select?.personId
        ? { id: "v1", electionId: "e1", personId: "owner-1", weight: 2 }
        : { evidence: { ia: "earlier-a", ib: "earlier-b" } }
    );
    await castOfficeVote(inPerson, staff, officePc, now);
    expect(logged().meta.sealedPrevious).toEqual({ ia: "earlier-a", ib: "earlier-b" });
  });

  it("logs no ballot id and no receipt code", async () => {
    const result = await castOfficeVote(inPerson, staff, officePc, now);
    const ballotId = mockDb.ballot.create.mock.calls[0][0].data.id;
    const text = JSON.stringify(mockDb.electionAccessLog.create.mock.calls);
    expect(text).not.toContain(ballotId);
    expect(text).not.toContain(result.receiptCode);
  });

  it("is refused once the owner has voted (online or at the office)", async () => {
    mockDb.electionVoter.updateMany.mockResolvedValue({ count: 0 });
    mockDb.electionVoter.findUnique.mockImplementation(async ({ select }) =>
      select?.personId
        ? { id: "v1", electionId: "e1", personId: "owner-1", weight: 2 }
        : { evidence: null, votedAt: now, annulledAt: null, revoteAllowed: false, tokenVersion: 1 }
    );
    await expect(castOfficeVote(inPerson, staff, officePc, now)).rejects.toThrow(errorMSG.alreadyVoted);
    expect(mockDb.ballot.create).not.toHaveBeenCalled();
  });

  it.each([
    ["without the «seen» tick", { document: { ...document, seen: false } }, errorMSG.documentNotSeen],
    ["without a document type", { document: { ...document, type: undefined } }, errorMSG.documentTypeRequired],
    ["with an unknown document type", { document: { ...document, type: "LIBRARY_CARD" } }, errorMSG.documentTypeRequired],
    ["without a document number", { document: { ...document, number: "  " } }, errorMSG.documentNumberRequired],
  ])("is refused %s", async (_what, change, message) => {
    await expect(
      castOfficeVote({ ...inPerson, ...change } as OfficeVoteData, staff, officePc, now)
    ).rejects.toThrow(message);
    nothingCast();
  });

  it("is refused for a voter not on the roll", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(null);
    await expect(castOfficeVote(inPerson, staff, officePc, now)).rejects.toThrow(errorMSG.voterNotFound);
    nothingCast();
  });
});

describe("a proxy vote", () => {
  it("records the representative and the power of attorney, channel PROXY", async () => {
    await castOfficeVote(byProxy, staff, officePc, now);
    const data = voterUpdate().data;
    expect(data).toMatchObject({ channel: "PROXY", proxyPersonId: "rep1", proxyName: "امید کاویانی" });
    expect(parseProxyDoc(data.proxyDocInfo)).toEqual({
      number: "۱۴۰۵۱۲۰۸۸۷۳۱",
      date: "۱۲ دی ۱۴۰۵",
      notaryOffice: "دفتر اسناد رسمی ۲۴۱ تهران",
      archived: true,
    });
    expect(logged()).toMatchObject({
      actorId: "admin-1",
      meta: { channel: "PROXY", proxyPersonId: "rep1", proxyName: "امید کاویانی" },
    });
  });

  it("seals the representative's own document as the evidence", async () => {
    await castOfficeVote(byProxy, staff, officePc, now);
    await expect(openSealed(keyA.privateKeyJwk, voterUpdate().data.evidence.ia)).resolves.toMatchObject({
      kind: "PROXY",
      documentType: "OLD_ID",
      documentNumber: "۰۰۶۹۸۲۱۴۵۳",
      representativeId: "rep1",
      representativeName: "امید کاویانی",
    });
  });

  it("creates a new representative inside the cast transaction", async () => {
    const { representativeId: _ignored, ...rest } = byProxy as Extract<OfficeVoteData, { channel: "PROXY" }>;
    await castOfficeVote(
      {
        ...rest,
        newRepresentative: {
          firstName: "امید",
          lastName: "کاویانی",
          IdNumber: "۰۰۶۹۸۲۱۴۵۳",
          phoneOne: "9125501830",
        },
      },
      staff,
      officePc,
      now
    );
    const created = mockDb.person.create.mock.calls[0][0].data;
    expect(created).toMatchObject({
      IdNumber: "0069821453",
      phoneOne: "09125501830",
      password: "hash:09125501830",
      role: "USER",
    });
    expect(voterUpdate().data.proxyPersonId).toBe(created.id);
    expect(mockDb.person.create.mock.invocationCallOrder[0]).toBeGreaterThan(
      mockDb.$transaction.mock.invocationCallOrder[0]
    );
  });

  it("refuses a new representative whose national ID is already on file", async () => {
    mockDb.person.findUnique.mockResolvedValue({ id: "someone" });
    const { representativeId: _ignored, ...rest } = byProxy as Extract<OfficeVoteData, { channel: "PROXY" }>;
    await expect(
      castOfficeVote(
        { ...rest, newRepresentative: { firstName: "a", lastName: "b", IdNumber: "0069821453", phoneOne: "09125501830" } },
        staff,
        officePc,
        now
      )
    ).rejects.toThrow(errorMSG.representativeIdTaken);
    nothingCast();
  });

  it.each([
    ["without the power of attorney's number", { proxyDoc: { ...proxyDoc, number: "" } }, errorMSG.proxyDocRequired],
    ["without its date", { proxyDoc: { ...proxyDoc, date: " " } }, errorMSG.proxyDocRequired],
    ["without its notary office", { proxyDoc: { ...proxyDoc, notaryOffice: "" } }, errorMSG.proxyDocRequired],
    ["without the «filed in the office» tick", { proxyDoc: { ...proxyDoc, archived: false } }, errorMSG.proxyDocNotArchived],
    ["without the power of attorney at all", { proxyDoc: undefined }, errorMSG.proxyDocRequired],
    ["without the representative's document", { document: undefined }, errorMSG.documentNotSeen],
    ["without the representative's ID check", { document: { ...byProxy.document, seen: false } }, errorMSG.documentNotSeen],
    ["without the representative's document number", { document: { ...byProxy.document, number: "" } }, errorMSG.documentNumberRequired],
    ["without a representative", { representativeId: undefined }, errorMSG.proxyRepresentativeRequired],
    [
      "with both an existing and a new representative",
      { newRepresentative: { firstName: "a", lastName: "b", IdNumber: "12345", phoneOne: "09120000000" } },
      errorMSG.proxyRepresentativeRequired,
    ],
  ])("is refused %s", async (_what, change, message) => {
    await expect(
      castOfficeVote({ ...byProxy, ...change } as OfficeVoteData, staff, officePc, now)
    ).rejects.toThrow(message);
    nothingCast();
  });

  it("refuses the owner as their own representative", async () => {
    await expect(
      castOfficeVote({ ...byProxy, representativeId: "owner-1" }, staff, officePc, now)
    ).rejects.toThrow(errorMSG.proxyRepresentativeIsOwner);
    nothingCast();
  });

  it("refuses a representative who is not on file", async () => {
    await expect(
      castOfficeVote({ ...byProxy, representativeId: "ghost" }, staff, officePc, now)
    ).rejects.toThrow(errorMSG.personNotFound);
    nothingCast();
  });

  it("is refused when the election is not taking votes", async () => {
    mockDb.$queryRaw.mockResolvedValue([
      { id: "e1", status: "CLOSED", opensAt: new Date(now.getTime() - hour), closesAt: new Date(now.getTime() + hour) },
    ]);
    await expect(castOfficeVote(byProxy, staff, officePc, now)).rejects.toThrow(
      errorMSG.electionNotAcceptingVotes
    );
    expect(mockDb.electionVoter.updateMany).not.toHaveBeenCalled();
  });
});
