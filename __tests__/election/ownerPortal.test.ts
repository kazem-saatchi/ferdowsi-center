import { db } from "@/lib/db";
import {
  getOwnerElection,
  listElectionNews,
  listOwnerElections,
  listReceipts,
  lookupReceipt,
  ownerParticipation,
} from "@/server/elections/ownerPortal";
import { getElectionResults } from "@/server/elections/results";
import lookupReceiptAction from "@/app/api/actions/election/lookupReceipt";
import getOwnerElectionAction from "@/app/api/actions/election/getOwnerElection";
import { isReceiptCode, normalizeReceiptCode } from "@/lib/election/receipt";
import { verifyToken } from "@/utils/auth";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

// ELEC-10: the owner portal. Results only once published; who took part
// without times or channels; and a receipt check that answers «شمارش شد»,
// «باطل شده» or «این کد یافت نشد», never the choices.

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));
jest.mock("@/utils/auth", () => ({ verifyToken: jest.fn() }));
jest.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined }) }));
jest.mock("@/server/elections/results", () => ({
  ...jest.requireActual("@/server/elections/results"),
  getElectionResults: jest.fn(),
}));

const mockDb = db as unknown as DbMock;
const mockResults = getElectionResults as jest.Mock;
const mockVerify = verifyToken as jest.Mock;

const at = new Date("2027-01-10T08:00:00Z");
const ELECTION = {
  id: "e1",
  title: "انتخابات ۱۴۰۶",
  description: null,
  weighting: "PER_UNIT",
  quorumPercent: 50,
  opensAt: new Date("2027-01-05T04:30:00Z"),
  closesAt: new Date("2027-01-12T16:30:00Z"),
  publishedAt: new Date("2027-01-13T09:00:00Z"),
  closedAt: new Date("2027-01-12T17:00:00Z"),
};

function electionIs(status: string, over: object = {}) {
  mockDb.election.findUnique.mockResolvedValue({ ...ELECTION, status, ...over });
}

/** The admin count, with everything owners must not get. */
const COUNT = {
  election: { ...ELECTION, status: "PUBLISHED", closedByName: "سمیرا احمدی" },
  inspectors: ["رضا بازرس"],
  annulments: [
    {
      voterId: "v-annulled",
      personName: "فرهاد زمانی",
      plaques: [402],
      reason: "رأی با لینک دیگری داده شد",
      annulledAt: at,
      annulledBy: "رضا بازرس",
      revoteAllowed: false,
      revoted: false,
    },
  ],
  turnout: {
    voters: 10,
    votedVoters: 7,
    totalWeight: 12,
    votedWeight: 9,
    quorumPercent: 50,
    quorumWeight: 6,
    quorumMet: true,
    byChannel: {
      ONLINE: { voters: 5, weight: 6 },
      IN_PERSON: { voters: 1, weight: 1 },
      PROXY: { voters: 1, weight: 2 },
    },
  },
  ballots: { counted: 7, annulled: 1, allBlank: 1 },
  checks: [{ kind: "BALLOTS_VOTERS", label: "", expected: 7, actual: 7, ok: true }],
  checksOk: true,
  races: [
    {
      raceId: "r1",
      title: "هیئت مدیره",
      seats: 1,
      alternates: 1,
      ranked: [
        {
          candidateId: "c1",
          personName: "علی",
          ownerName: "علی",
          isRepresentative: false,
          plaques: [100],
          weight: 5,
          ballots: 4,
          rank: 1,
          share: 5 / 9,
          outcome: "ELECTED",
          ties: [],
        },
      ],
      withdrawn: [],
      blank: { weight: 2, ballots: 2 },
      ballotsWithChoice: 5,
      ties: [],
    },
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  mockResults.mockResolvedValue(COUNT);
});

//------------------------------------------------------------------------------

describe("getOwnerElection: what each status shows", () => {
  it("a draft is not found, for owners as for anyone", async () => {
    electionIs("DRAFT");
    await expect(getOwnerElection("e1", "USER")).rejects.toThrow(errorMSG.electionNotFound);
    mockDb.election.findUnique.mockResolvedValue(null);
    await expect(getOwnerElection("e1", "USER")).rejects.toThrow(errorMSG.electionNotFound);
  });

  it("while OPEN: the candidates and the period, never a result", async () => {
    electionIs("OPEN");
    mockDb.electionRace.findMany.mockResolvedValue([
      {
        id: "r1",
        title: "هیئت مدیره",
        seats: 5,
        alternates: 2,
        maxChoices: 5,
        candidates: [
          { id: "c2", personName: "ب", ownerName: "ب", isRepresentative: false, plaques: [2], bio: null, statement: null, withdrawn: false, sortOrder: 2 },
          { id: "c1", personName: "الف", ownerName: "الف", isRepresentative: false, plaques: [1], bio: "سوابق", statement: null, withdrawn: false, sortOrder: 1 },
        ],
      },
    ]);
    const view = await getOwnerElection("e1", "USER");
    expect(view.phase).toBe("CANDIDATES");
    if (view.phase !== "CANDIDATES") return;
    expect(view.races[0].candidates.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(Object.keys(view.races[0].candidates[0]).sort()).toEqual(
      ["bio", "id", "isRepresentative", "ownerName", "personName", "plaques", "statement", "withdrawn"].sort()
    );
    expect(view.election.opensAt).toEqual(ELECTION.opensAt);
    expect(view.election.closesAt).toEqual(ELECTION.closesAt);
    expect(view.election.publishedAt).toBeNull();
    expect(mockResults).not.toHaveBeenCalled();
    expect(mockDb.electionVoter.findMany).not.toHaveBeenCalled();
    expect(mockDb.ballot.findMany).not.toHaveBeenCalled();
  });

  it("CLOSED but not published: no results, no participation", async () => {
    electionIs("CLOSED", { publishedAt: null });
    const view = await getOwnerElection("e1", "USER");
    expect(view).toEqual({ phase: "AWAITING", election: expect.any(Object) });
    expect(mockResults).not.toHaveBeenCalled();
    expect(mockDb.electionVoter.findMany).not.toHaveBeenCalled();
    expect(mockDb.electionTally.findMany).not.toHaveBeenCalled();
  });

  it("CANCELLED: the reason from the log", async () => {
    electionIs("CANCELLED");
    mockDb.electionAccessLog.findFirst.mockResolvedValue({ meta: { reason: "مجمع تعویق داد" } });
    const view = await getOwnerElection("e1", "USER");
    expect(view).toMatchObject({ phase: "CANCELLED", reason: "مجمع تعویق داد" });
    expect(mockResults).not.toHaveBeenCalled();
  });

  it("PUBLISHED: results, turnout and who took part, without what owners must not see", async () => {
    electionIs("PUBLISHED");
    mockDb.electionVoter.findMany.mockResolvedValue([]);
    const view = await getOwnerElection("e1", "USER");
    expect(view.phase).toBe("PUBLISHED");
    if (view.phase !== "PUBLISHED") return;
    expect(view.results.turnout).toEqual({
      voters: 10,
      votedVoters: 7,
      totalWeight: 12,
      votedWeight: 9,
      quorumPercent: 50,
      quorumWeight: 6,
      quorumMet: true,
    });
    expect(view.results.races[0].ranked[0]).toMatchObject({ personName: "علی", outcome: "ELECTED" });
    const json = JSON.stringify(view);
    for (const hidden of ["byChannel", "annulments", "checks", "inspectors", "closedByName", "رضا بازرس", "رأی با لینک دیگری داده شد", "v-annulled"]) {
      expect(json).not.toContain(hidden);
    }
    expect(view.election.publishedAt).toEqual(ELECTION.publishedAt);
  });

  it("shows the admin-panel link to ADMIN always, to MANAGER only once published", async () => {
    mockDb.electionVoter.findMany.mockResolvedValue([]);
    electionIs("PUBLISHED");
    expect((await getOwnerElection("e1", "MANAGER")).election.adminLink).toBe(true);
    expect((await getOwnerElection("e1", "ADMIN")).election.adminLink).toBe(true);
    expect((await getOwnerElection("e1", "USER")).election.adminLink).toBe(false);
    electionIs("CLOSED");
    expect((await getOwnerElection("e1", "MANAGER")).election.adminLink).toBe(false);
    expect((await getOwnerElection("e1", "ADMIN")).election.adminLink).toBe(true);
  });
});

describe("ownerParticipation", () => {
  const voter = (personName: string, over: object = {}) => ({
    personName,
    plaques: [101],
    votedAt: at,
    annulledAt: null,
    revoteAllowed: false,
    ...over,
  });

  it("names and plaques only: no times, no channels, no ids, no weights", async () => {
    mockDb.electionVoter.findMany.mockResolvedValue([voter("ب"), voter("الف")]);
    const people = await ownerParticipation("e1");
    expect(people).toEqual([
      { personName: "الف", plaques: [101], annulled: false },
      { personName: "ب", plaques: [101], annulled: false },
    ]);
    const select = mockDb.electionVoter.findMany.mock.calls[0][0].select;
    expect(select).not.toHaveProperty("channel");
    expect(select).not.toHaveProperty("weight");
    expect(select).not.toHaveProperty("id");
    expect(JSON.stringify(people)).not.toContain("2027");
  });

  it("asks only for voters who voted or whose vote was annulled", async () => {
    mockDb.electionVoter.findMany.mockResolvedValue([]);
    await ownerParticipation("e1");
    expect(mockDb.electionVoter.findMany.mock.calls[0][0].where).toEqual({
      electionId: "e1",
      OR: [{ votedAt: { not: null } }, { annulledAt: { not: null } }],
    });
  });

  it("marks an annulled vote, but not one replaced by a revote that counts", async () => {
    mockDb.electionVoter.findMany.mockResolvedValue([
      voter("ابطال بدون رأی مجدد", { annulledAt: at }),
      voter("رأی مجدد هنوز نداده", { annulledAt: at, revoteAllowed: true, votedAt: null }),
      voter("دوباره رأی داد", { annulledAt: at, revoteAllowed: true }),
    ]);
    const people = await ownerParticipation("e1");
    const annulled = Object.fromEntries(people.map((p) => [p.personName, p.annulled]));
    expect(annulled).toEqual({
      "ابطال بدون رأی مجدد": true,
      "رأی مجدد هنوز نداده": true,
      "دوباره رأی داد": false,
    });
  });
});

//------------------------------------------------------------------------------

describe("normalizeReceiptCode", () => {
  it.each([
    ["K7QM-4XR2", "K7QM4XR2"],
    ["k7qm-4xr2", "K7QM4XR2"],
    ["  K7QM 4XR2 ", "K7QM4XR2"],
    ["K۷QM-۴XR۲", "K7QM4XR2"],
    ["K٧QM-٤XR٢", "K7QM4XR2"],
    ["K7QM–4XR2", "K7QM4XR2"],
    ["K7QM—4XR2", "K7QM4XR2"],
    ["\u200fK7QM\u200c-\u200e4XR2", "K7QM4XR2"],
    ["K7QM\u00a04XR2", "K7QM4XR2"],
  ])("%j → %s", (input, expected) => {
    expect(normalizeReceiptCode(input)).toBe(expected);
    expect(isReceiptCode(normalizeReceiptCode(input))).toBe(true);
  });

  it("rejects what cannot be a code", () => {
    for (const code of ["", "K7QM4XR", "K7QM4XR2X", "K0QM4XR2", "K7QM4XRI", "کد رهگیری"]) {
      expect(isReceiptCode(normalizeReceiptCode(code))).toBe(false);
    }
  });
});

describe("lookupReceipt", () => {
  function ballotIs(ballot: object | null) {
    mockDb.ballot.findUnique.mockResolvedValue(ballot);
  }

  it("answers «شمارش شد» for a counted ballot of this election", async () => {
    electionIs("PUBLISHED");
    ballotIs({ electionId: "e1", annulled: false });
    expect(await lookupReceipt({ electionId: "e1", code: "k7qm-4xr2" })).toEqual({
      code: "K7QM-4XR2",
      status: "COUNTED",
    });
    expect(mockDb.ballot.findUnique).toHaveBeenCalledWith({
      where: { receiptCode: "K7QM4XR2" },
      select: { electionId: true, annulled: true },
    });
  });

  it("answers «باطل شده» for an annulled ballot", async () => {
    electionIs("PUBLISHED");
    ballotIs({ electionId: "e1", annulled: true });
    expect(await lookupReceipt({ electionId: "e1", code: "K۷QM ۴XR۲" })).toEqual({
      code: "K7QM-4XR2",
      status: "ANNULLED",
    });
  });

  it("answers «این کد یافت نشد» for an unknown code and for another election's code", async () => {
    electionIs("PUBLISHED");
    ballotIs(null);
    expect((await lookupReceipt({ electionId: "e1", code: "K7QM4XR2" })).status).toBe("NOT_FOUND");
    ballotIs({ electionId: "e-other", annulled: false });
    expect((await lookupReceipt({ electionId: "e1", code: "K7QM4XR2" })).status).toBe("NOT_FOUND");
  });

  it("does not query ballots for input that cannot be a code", async () => {
    electionIs("PUBLISHED");
    expect((await lookupReceipt({ electionId: "e1", code: "hello" })).status).toBe("NOT_FOUND");
    expect(mockDb.ballot.findUnique).not.toHaveBeenCalled();
  });

  it.each(["OPEN", "CLOSED"])("is refused while %s, without touching ballots", async (status) => {
    electionIs(status);
    await expect(lookupReceipt({ electionId: "e1", code: "K7QM4XR2" })).rejects.toThrow(
      errorMSG.receiptsNotPublished
    );
    expect(mockDb.ballot.findUnique).not.toHaveBeenCalled();
  });

  it.each(["DRAFT", "CANCELLED"])("is refused for a %s election", async (status) => {
    electionIs(status);
    await expect(lookupReceipt({ electionId: "e1", code: "K7QM4XR2" })).rejects.toThrow();
    expect(mockDb.ballot.findUnique).not.toHaveBeenCalled();
  });

  it("refuses an over-long input", async () => {
    electionIs("PUBLISHED");
    await expect(lookupReceipt({ electionId: "e1", code: "K".repeat(65) })).rejects.toThrow();
  });

  it("returns the status and the code only: no candidate, name, weight or time", async () => {
    electionIs("PUBLISHED");
    // Even if a ballot row came back with more than was asked for.
    ballotIs({
      electionId: "e1",
      annulled: false,
      blank: true,
      id: "b-secret",
      choices: [{ candidateId: "c1", candidate: { personName: "علی" } }],
      weight: 3,
      createdAt: at,
    });
    const answer = await lookupReceipt({ electionId: "e1", code: "K7QM4XR2" });
    expect(Object.keys(answer).sort()).toEqual(["code", "status"]);
    const json = JSON.stringify(answer);
    for (const leak of ["c1", "علی", "b-secret", "blank", "weight", "2027", "choices"]) {
      expect(json).not.toContain(leak);
    }
  });
});

describe("listReceipts", () => {
  it("every code with its status, sorted by code, nothing else", async () => {
    electionIs("PUBLISHED");
    mockDb.ballot.findMany.mockResolvedValue([
      { receiptCode: "Q1WE8RTY", annulled: false, blank: true, choices: [{ candidateId: "c1" }] },
      { receiptCode: "A2FX9KLM", annulled: false },
      { receiptCode: "F3VD2MZA", annulled: true },
    ]);
    const list = await listReceipts("e1");
    expect(list).toEqual([
      { code: "A2FX-9KLM", status: "COUNTED" },
      { code: "F3VD-2MZA", status: "ANNULLED" },
      { code: "Q1WE-8RTY", status: "COUNTED" },
    ]);
    expect(mockDb.ballot.findMany).toHaveBeenCalledWith({
      where: { electionId: "e1" },
      select: { receiptCode: true, annulled: true },
      orderBy: { receiptCode: "asc" },
    });
    const json = JSON.stringify(list);
    for (const leak of ["c1", "blank", "choices", "weight", "2027"]) {
      expect(json).not.toContain(leak);
    }
  });

  it.each(["OPEN", "CLOSED"])("is refused while %s", async (status) => {
    electionIs(status);
    await expect(listReceipts("e1")).rejects.toThrow(errorMSG.receiptsNotPublished);
    expect(mockDb.ballot.findMany).not.toHaveBeenCalled();
  });
});

//------------------------------------------------------------------------------

describe("the owner list and the news", () => {
  it("lists every election but drafts", async () => {
    mockDb.election.findMany.mockResolvedValue([]);
    await listOwnerElections();
    expect(mockDb.election.findMany.mock.calls[0][0].where).toEqual({
      status: { in: ["OPEN", "CLOSED", "PUBLISHED", "CANCELLED"] },
    });
  });

  it("a published election is a news item, newest first, linking to its page", async () => {
    mockDb.election.findMany.mockResolvedValue([
      { id: "e1", title: "انتخابات ۱۴۰۶", publishedAt: ELECTION.publishedAt },
    ]);
    expect(await listElectionNews()).toEqual([
      { electionId: "e1", title: "انتخابات ۱۴۰۶", publishedAt: ELECTION.publishedAt },
    ]);
    expect(mockDb.election.findMany).toHaveBeenCalledWith({
      where: { status: "PUBLISHED", publishedAt: { not: null } },
      select: { id: true, title: true, publishedAt: true },
      orderBy: { publishedAt: "desc" },
    });
  });
});

describe("the owner actions", () => {
  it("need a session, and any signed-in role will do", async () => {
    mockVerify.mockResolvedValue({ success: false, message: "no" });
    expect(await lookupReceiptAction({ electionId: "e1", code: "K7QM4XR2" })).toMatchObject({
      success: false,
      message: errorMSG.unauthorized,
    });
    expect(mockDb.election.findUnique).not.toHaveBeenCalled();

    mockVerify.mockResolvedValue({ success: true, message: "ok", person: { id: "p1", role: "USER" } });
    electionIs("PUBLISHED");
    mockDb.ballot.findUnique.mockResolvedValue({ electionId: "e1", annulled: false });
    expect(await lookupReceiptAction({ electionId: "e1", code: "K7QM4XR2" })).toMatchObject({
      success: true,
      data: { status: "COUNTED" },
    });
  });

  it("hand the viewer's role from the session, not from an argument", async () => {
    mockVerify.mockResolvedValue({ success: true, message: "ok", person: { id: "p1", role: "MANAGER" } });
    electionIs("PUBLISHED");
    mockDb.electionVoter.findMany.mockResolvedValue([]);
    const response = await getOwnerElectionAction("e1");
    expect(response.data?.election.adminLink).toBe(true);
  });

  it("refuse the receipt check before publishing", async () => {
    mockVerify.mockResolvedValue({ success: true, message: "ok", person: { id: "p1", role: "USER" } });
    electionIs("CLOSED");
    expect(await lookupReceiptAction({ electionId: "e1", code: "K7QM4XR2" })).toEqual({
      success: false,
      message: errorMSG.receiptsNotPublished,
    });
  });
});
