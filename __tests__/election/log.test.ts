import { db } from "@/lib/db";
import { describeLogMeta, logEventLabel, LOG_EVENT_LABEL } from "@/lib/election/logEvents";
import { LOG_PAGE_SIZE, listElectionLog } from "@/server/elections/queries";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));

const mockDb = db as unknown as DbMock;
const at = new Date("2027-01-09T07:30:00Z");

beforeEach(() => jest.clearAllMocks());

describe("log labels", () => {
  it("has a Persian label for every event the app writes", () => {
    for (const event of [
      "ELECTION_CREATED",
      "ELECTION_UPDATED",
      "DESCRIPTION_CHANGED",
      "CLOSE_EXTENDED",
      "ELECTION_CANCELLED",
      "RACE_ADDED",
      "RACE_UPDATED",
      "RACE_DELETED",
      "INSPECTOR_ADDED",
      "INSPECTOR_REMOVED",
      "INSPECTOR_KEY_SET",
      "CANDIDATE_ADDED",
      "CANDIDATE_UPDATED",
      "CANDIDATE_DELETED",
      "CANDIDATE_WITHDRAWN",
      "ELECTION_OPENED",
      "ELECTION_CLOSED",
      "LINK_COPIED",
      "LINK_WHATSAPP",
      "LINK_REISSUED",
      "LINKS_EXPORTED",
      "LINK_OPENED",
      "IDENTITY_SUBMITTED",
      "BALLOT_CAST",
      "REPORT_VIEWED",
    ]) {
      expect(LOG_EVENT_LABEL[event]).toMatch(/[\u0600-\u06ff]/);
    }
    expect(logEventLabel("SOMETHING_NEW")).toBe("SOMETHING_NEW");
  });

  it("describes a row from named fields", () => {
    expect(describeLogMeta("ELECTION_OPENED", { voters: 148, inspectors: ["a", "b"] })).toBe(
      "۱۴۸ رأی‌دهنده · ۲ بازرس"
    );
    expect(describeLogMeta("BALLOT_CAST", { channel: "PROXY", proxyName: "رضا امینی" })).toBe(
      "وکالتی · وکیل: رضا امینی"
    );
    expect(describeLogMeta("LINK_REISSUED", { reason: "گوشی گم شده", newPhone: "09121234567" })).toBe(
      "گوشی گم شده · شماره‌ی موبایل عوض شد"
    );
    expect(describeLogMeta("ELECTION_CLOSED", { ballots: 118 })).toBe(
      "۱۱۸ برگه، به ترتیب تصادفی بازنویسی شد"
    );
    expect(describeLogMeta("REPORT_VIEWED", { flags: 3 })).toBe("");
    expect(describeLogMeta("LINK_OPENED", null)).toBe("");
  });

  it("never shows sealed values", () => {
    const sealed = { "insp-1": "v1.SEALED-BLOB", "insp-2": "v1.OTHER-BLOB" };
    const text = [
      describeLogMeta("IDENTITY_SUBMITTED", { resubmitted: true, sealedPrevious: sealed }),
      describeLogMeta("BALLOT_CAST", { channel: "IN_PERSON", sealedPrevious: sealed }),
      describeLogMeta("UNKNOWN", { evidence: sealed, sealedBallot: sealed }),
    ].join(" ");
    expect(text).not.toContain("BLOB");
    expect(text).toContain("ثبت دوباره");
  });
});

describe("listElectionLog", () => {
  function setUp() {
    mockDb.election.findUnique.mockResolvedValue({ id: "e1" });
    mockDb.electionAccessLog.count.mockResolvedValue(120);
    mockDb.electionAccessLog.findMany.mockImplementation(async (args: { distinct?: string[] }) =>
      args.distinct
        ? [
            { actorId: "admin-1", meta: { actorName: "سمیرا احمدی" } },
            { actorId: "p-insp", meta: { actorName: "مهناز کریمی" } },
          ]
        : [
            {
              id: "l2",
              electionId: "e1",
              voterId: "v1",
              event: "IDENTITY_SUBMITTED",
              actorId: null,
              ip: "185.112.33.9",
              userAgent: "UA",
              country: "IR",
              city: "Tehran",
              at,
              meta: {
                device: "Android 13 · Chrome",
                screen: "412x915",
                resubmitted: true,
                sealedPrevious: { "insp-1": "v1.SEALED-BLOB" },
              },
            },
            {
              id: "l1",
              electionId: "e1",
              voterId: null,
              event: "INSPECTOR_ADDED",
              actorId: "admin-1",
              ip: null,
              userAgent: null,
              country: null,
              city: null,
              at,
              meta: { actorName: "سمیرا احمدی", personName: "مهناز کریمی" },
            },
          ]
    );
    mockDb.electionAccessLog.groupBy.mockResolvedValue([
      { event: "INSPECTOR_ADDED", _count: { _all: 2 } },
      { event: "IDENTITY_SUBMITTED", _count: { _all: 9 } },
    ]);
    mockDb.electionInspector.findMany.mockResolvedValue([{ personId: "p-insp" }]);
    mockDb.electionVoter.findMany.mockImplementation(async (args: { where: { id?: unknown } }) =>
      args.where.id
        ? [{ id: "v1", personName: "ژاله نوروزی", plaques: [126] }]
        : [{ id: "v1" }, { id: "v7" }]
    );
  }

  it("returns a page newest first, with labels' details and never the meta", async () => {
    setUp();
    const page = await listElectionLog({ electionId: "e1", page: 2 });
    const rows = mockDb.electionAccessLog.findMany.mock.calls.find((c) => !c[0].distinct)![0];
    expect(rows).toMatchObject({
      where: { electionId: "e1" },
      orderBy: [{ at: "desc" }, { id: "desc" }],
      skip: LOG_PAGE_SIZE,
      take: LOG_PAGE_SIZE,
    });
    expect(page.total).toBe(120);
    expect(page.rows[0]).toEqual({
      id: "l2",
      at,
      event: "IDENTITY_SUBMITTED",
      actorId: null,
      actorName: null,
      actorIsInspector: false,
      voterId: "v1",
      voterName: "ژاله نوروزی",
      voterPlaques: [126],
      ip: "185.112.33.9",
      country: "IR",
      city: "Tehran",
      device: "Android 13 · Chrome · 412x915",
      userAgent: "UA",
      details: "ثبت دوباره · ثبت قبلی، مهر و موم، در گزارش ماند",
    });
    // The inspector added is not the voter of the row.
    expect(page.rows[1]).toMatchObject({ actorName: "سمیرا احمدی", voterName: null });
    expect(JSON.stringify(page)).not.toContain("SEALED-BLOB");
    expect(page.events).toEqual([
      { event: "IDENTITY_SUBMITTED", count: 9 },
      { event: "INSPECTOR_ADDED", count: 2 },
    ]);
    expect(page.actors).toEqual([
      { id: "admin-1", name: "سمیرا احمدی", inspector: false },
      { id: "p-insp", name: "مهناز کریمی", inspector: true },
    ]);
  });

  it("filters by event, actor and voter name or plaque", async () => {
    setUp();
    await listElectionLog({
      electionId: "e1",
      event: "BALLOT_CAST",
      actorId: "admin-1",
      voter: "۱۲۶",
    });
    const voterSearch = mockDb.electionVoter.findMany.mock.calls[0][0];
    expect(voterSearch.where.OR).toContainEqual({ plaques: { has: 126 } });
    const rows = mockDb.electionAccessLog.findMany.mock.calls.find((c) => !c[0].distinct)![0];
    expect(rows.where).toEqual({
      electionId: "e1",
      event: "BALLOT_CAST",
      actorId: "admin-1",
      AND: [{ voterId: { in: ["v1", "v7"] } }],
    });
    expect(mockDb.electionAccessLog.count).toHaveBeenCalledWith({ where: rows.where });
  });

  it("filters by one voter id", async () => {
    setUp();
    await listElectionLog({ electionId: "e1", voterId: "v1" });
    const rows = mockDb.electionAccessLog.findMany.mock.calls.find((c) => !c[0].distinct)![0];
    expect(rows.where).toEqual({ electionId: "e1", AND: [{ voterId: "v1" }] });
  });
});
