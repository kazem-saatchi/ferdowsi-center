import { db } from "@/lib/db";
import {
  buildReport,
  flagAbroad,
  flagAfterCopy,
  flagRepeated,
  flagSameDevice,
  ReportEvent,
} from "@/server/elections/suspicious";
import { viewSuspiciousReport } from "@/server/elections/audit";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));

const mockDb = db as unknown as DbMock;
const actor = { id: "admin-1", firstName: "سمیرا", lastName: "احمدی" };
const t0 = new Date("2027-01-09T07:30:00Z").getTime();
const min = (m: number) => new Date(t0 + m * 60_000);

const UA_A = "Mozilla/5.0 (Linux; Android 13; K) Chrome/119.0.0.0 Mobile";
const UA_B = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) Safari/604.1";

const ev = (over: Partial<ReportEvent>): ReportEvent => ({
  voterId: null,
  event: "BALLOT_CAST",
  at: min(0),
  ip: null,
  userAgent: null,
  country: "IR",
  city: "Tehran",
  actorName: null,
  channel: null,
  device: null,
  reason: null,
  ...over,
});

const ballot = (voterId: string, at: Date, over: Partial<ReportEvent> = {}) =>
  ev({ voterId, at, event: "BALLOT_CAST", channel: "ONLINE", ip: "185.112.33.9", userAgent: UA_A, ...over });

beforeEach(() => jest.clearAllMocks());

describe("same IP and device within 10 minutes", () => {
  it("flags ballots of different voters from one IP and user agent", () => {
    const flags = flagSameDevice([
      ballot("v1", min(0), { device: "Android 13 · Chrome" }),
      ballot("v2", min(4)),
      ballot("v3", min(13)),
    ]);
    expect(flags).toEqual([
      {
        ip: "185.112.33.9",
        userAgent: UA_A,
        device: "Android 13 · Chrome",
        from: min(0),
        to: min(13),
        ballots: 3,
        voterIds: ["v1", "v2", "v3"],
      },
    ]);
  });

  it("does not flag the same IP with another user agent (the center's Wi-Fi)", () => {
    expect(flagSameDevice([ballot("v1", min(0)), ballot("v2", min(2), { userAgent: UA_B })])).toEqual(
      []
    );
  });

  it("does not flag ballots more than 10 minutes apart", () => {
    expect(flagSameDevice([ballot("v1", min(0)), ballot("v2", min(10.5))])).toEqual([]);
  });

  it("does not flag office votes, which all come from the office computer", () => {
    expect(
      flagSameDevice([
        ballot("v1", min(0), { channel: "IN_PERSON", actorName: "کیوان مرادی" }),
        ballot("v2", min(1), { channel: "PROXY", actorName: "کیوان مرادی" }),
      ])
    ).toEqual([]);
  });
});

describe("ballot within 5 minutes after an admin copied the link", () => {
  const copy = (voterId: string, at: Date, event = "LINK_COPIED") =>
    ev({ voterId, at, event, actorName: "کیوان مرادی" });

  it("flags a ballot 3 minutes after the copy, with who copied", () => {
    expect(flagAfterCopy([copy("v1", min(0)), ballot("v1", min(3.5))])).toEqual([
      {
        voterId: "v1",
        copiedAt: min(0),
        copiedBy: "کیوان مرادی",
        via: "LINK_COPIED",
        castAt: min(3.5),
        minutes: 3,
      },
    ]);
  });

  it("counts opening WhatsApp with the link as a copy", () => {
    expect(flagAfterCopy([copy("v1", min(0), "LINK_WHATSAPP"), ballot("v1", min(1))])).toHaveLength(1);
  });

  it("does not flag a ballot more than 5 minutes later, or another voter's copy", () => {
    expect(flagAfterCopy([copy("v1", min(0)), ballot("v1", min(6))])).toEqual([]);
    expect(flagAfterCopy([copy("v2", min(0)), ballot("v1", min(1))])).toEqual([]);
  });

  it("does not flag a copy after the ballot", () => {
    expect(flagAfterCopy([ballot("v1", min(0)), copy("v1", min(1))])).toEqual([]);
  });

  it("measures from the latest copy before the ballot", () => {
    const [flag] = flagAfterCopy([copy("v1", min(0)), copy("v1", min(20)), ballot("v1", min(22))]);
    expect(flag.copiedAt).toEqual(min(20));
    expect(flag.minutes).toBe(2);
  });
});

describe("identity step more than once, or a new link", () => {
  const identity = (voterId: string, at: Date) => ev({ voterId, at, event: "IDENTITY_SUBMITTED" });

  it("flags two identity submissions and a reissue", () => {
    expect(
      flagRepeated([
        identity("v1", min(0)),
        identity("v1", min(30)),
        ev({ voterId: "v2", at: min(5), event: "LINK_REISSUED", actorName: "سمیرا احمدی", reason: "شماره عوض شده" }),
      ])
    ).toEqual([
      { voterId: "v1", identityTimes: [min(0), min(30)], reissues: [] },
      {
        voterId: "v2",
        identityTimes: [],
        reissues: [{ at: min(5), by: "سمیرا احمدی", reason: "شماره عوض شده" }],
      },
    ]);
  });

  it("does not flag a single identity submission", () => {
    expect(flagRepeated([identity("v1", min(0)), ballot("v1", min(1))])).toEqual([]);
  });
});

describe("votes from outside Iran", () => {
  it("lists ballots with a country other than IR", () => {
    expect(
      flagAbroad([ballot("v1", min(0), { country: "DE", city: "Frankfurt" }), ballot("v2", min(1), { country: "tr" })])
    ).toEqual([
      { voterId: "v1", country: "DE", city: "Frankfurt", at: min(0) },
      { voterId: "v2", country: "TR", city: "Tehran", at: min(1) },
    ]);
  });

  it("does not list Iran, an unknown country, or an office vote", () => {
    expect(
      flagAbroad([
        ballot("v1", min(0)),
        ballot("v2", min(1), { country: null }),
        ballot("v3", min(2), { country: "DE", channel: "IN_PERSON" }),
      ])
    ).toEqual([]);
  });
});

describe("buildReport", () => {
  it("names each flagged voter once, with whether they voted and were annulled", () => {
    const report = buildReport(
      [
        ballot("v1", min(0), { country: "DE" }),
        ballot("v2", min(3)),
        ev({ voterId: "v4", event: "LINK_REISSUED", at: min(1) }),
      ],
      [
        { id: "v1", personName: "ژاله نوروزی", plaques: [126], votedAt: min(0), annulledAt: null },
        { id: "v2", personName: "فرهاد زمانی", plaques: [402], votedAt: min(3), annulledAt: min(60) },
        { id: "v3", personName: "بی‌پرچم", plaques: [1], votedAt: null, annulledAt: null },
        { id: "v4", personName: "نادر فتحی", plaques: [147], votedAt: null, annulledAt: null },
      ]
    );
    expect(Object.keys(report.voters).sort()).toEqual(["v1", "v2", "v4"]);
    expect(report.voters.v2).toEqual({
      id: "v2",
      personName: "فرهاد زمانی",
      plaques: [402],
      voted: true,
      annulled: true,
    });
    expect(report.abroadByCountry).toEqual([{ country: "DE", ballots: 1 }]);
    expect(report.sameDevice).toHaveLength(1);
  });
});

describe("viewSuspiciousReport", () => {
  it("is refused for a draft, without logging a view", async () => {
    mockDb.election.findUnique.mockResolvedValue({ id: "e1", status: "DRAFT" });
    await expect(viewSuspiciousReport("e1", actor)).rejects.toThrow(errorMSG.electionNotStarted);
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it("logs every view as REPORT_VIEWED, during voting too, and reads no ballot", async () => {
    mockDb.election.findUnique.mockResolvedValue({ id: "e1", status: "OPEN" });
    mockDb.electionAccessLog.findMany.mockResolvedValue([
      {
        voterId: "v1",
        event: "BALLOT_CAST",
        at: min(0),
        ip: "185.112.33.9",
        userAgent: UA_A,
        country: "IR",
        city: "Tehran",
        meta: { channel: "ONLINE", device: "Android 13 · Chrome" },
      },
      {
        voterId: "v2",
        event: "BALLOT_CAST",
        at: min(2),
        ip: "185.112.33.9",
        userAgent: UA_A,
        country: "IR",
        city: "Tehran",
        meta: { channel: "ONLINE" },
      },
      {
        voterId: "v2",
        event: "IDENTITY_SUBMITTED",
        at: min(1),
        ip: null,
        userAgent: null,
        country: null,
        city: null,
        meta: { resubmitted: true, sealedPrevious: { "insp-1": "v1.SEALED-BLOB" } },
      },
    ]);
    mockDb.electionVoter.findMany.mockResolvedValue([
      { id: "v1", personName: "ژاله نوروزی", plaques: [126], votedAt: min(0), annulledAt: null },
      { id: "v2", personName: "فرهاد زمانی", plaques: [402], votedAt: min(2), annulledAt: null },
    ]);
    mockDb.electionAccessLog.create.mockResolvedValue({});

    const report = await viewSuspiciousReport("e1", actor);
    expect(report.sameDevice).toHaveLength(1);
    expect(report.flags).toBe(1);
    expect(mockDb.electionAccessLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        electionId: "e1",
        event: "REPORT_VIEWED",
        actorId: "admin-1",
        meta: { actorName: "سمیرا احمدی", flags: 1 },
      }),
    });
    expect(mockDb.ballot.findMany).not.toHaveBeenCalled();
    expect(mockDb.ballotChoice.findMany).not.toHaveBeenCalled();
    expect(JSON.stringify(report)).not.toContain("SEALED-BLOB");
  });
});
