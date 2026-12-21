import { db } from "@/lib/db";
import {
  listInspectorVoters,
  openEvidence,
  referVoter,
  relatedVoters,
  reviewEvidence,
  viewVoterRecord,
} from "@/server/elections/voterRecord";
import { sealForInspectors } from "@/server/elections/seal";
import { generateInspectorKeyPair, InspectorKeyPair } from "@/lib/election/sealOpen";
import {
  mentionsEvidence,
  openEvidenceCopies,
  sameOnlineValues,
} from "@/lib/election/inspectorOpen";
import { onFileIdKind, OnlineEvidence, sameNationalId } from "@/lib/election/evidence";
import { errorMSG, successMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));

const mockDb = db as unknown as DbMock;
const hour = 3600_000;
const now = new Date("2027-01-06T09:00:00Z");
const min = (m: number) => new Date(now.getTime() - 60 * 60_000 + m * 60_000);

const admin = { id: "p-admin", firstName: "کیوان", lastName: "مرادی" };
const inspectorPerson = { id: "p-insp", firstName: "مهناز", lastName: "کریمی" };
const inspector = { id: "ia", electionId: "e1" };

const election = {
  id: "e1",
  title: "انتخابات هیئت مدیره",
  status: "OPEN",
  weighting: "PER_UNIT",
  opensAt: new Date(now.getTime() - 24 * hour),
  closesAt: new Date(now.getTime() + 24 * hour),
};

let keyA: InspectorKeyPair;
let keyB: InspectorKeyPair;

const online = (nationalId: string, at: Date): OnlineEvidence => ({
  kind: "ONLINE",
  nationalId,
  birthDate: "1360/01/01",
  declaredAt: at.toISOString(),
});

function voter(over: Record<string, unknown> = {}) {
  return {
    id: "v1",
    electionId: "e1",
    personId: "person-1",
    personName: "فرهاد زمانی",
    phone: "09368120045",
    plaques: [402],
    unitCount: 1,
    area: 46,
    weight: 1,
    evidence: { ia: "v1.SEALED-EVIDENCE-A", ib: "v1.SEALED-EVIDENCE-B" },
    evidenceAt: min(3),
    referredAt: null,
    referredBy: null,
    referNote: null,
    tokenHash: "HASH-OF-TOKEN",
    tokenCipher: "CIPHER-OF-TOKEN",
    tokenVersion: 1,
    firstSentAt: min(0),
    lastSentAt: min(0),
    sendCount: 1,
    firstOpenedAt: min(2),
    votedAt: min(4),
    channel: "ONLINE",
    proxyPersonId: null,
    proxyName: null,
    proxyDocInfo: null,
    proxyDocKey: null,
    castIp: "185.112.33.9",
    castUa: "UA-1",
    castCountry: "IR",
    castCity: "Tehran",
    castDevice: "Android 13 · Chrome · SM-A325F",
    sealedBallot: { ia: "v1.SEALED-BALLOT-A", ib: "v1.SEALED-BALLOT-B" },
    ballotCheck: "BALLOT-CHECK-HEX",
    annulledAt: null,
    annulledBy: null,
    annulReason: null,
    revoteAllowed: false,
    election,
    ...over,
  };
}

const log = (over: Record<string, unknown>) => ({
  id: `l${Math.round((over.at as Date).getTime() / 1000)}`,
  electionId: "e1",
  voterId: "v1",
  actorId: null,
  ip: null,
  userAgent: null,
  country: null,
  city: null,
  meta: {},
  ...over,
});

const ROWS = [
  log({ at: min(0), event: "LINK_COPIED", actorId: "p-admin", meta: { actorName: "کیوان مرادی" } }),
  log({
    at: min(2),
    event: "LINK_OPENED",
    ip: "185.112.33.9",
    userAgent: "UA-1",
    country: "IR",
    city: "Tehran",
    meta: { device: "Android 13 · Chrome · SM-A325F", acceptLanguage: "fa-IR", timeZone: "Asia/Tehran" },
  }),
  log({
    at: min(3),
    event: "IDENTITY_SUBMITTED",
    ip: "185.112.33.9",
    userAgent: "UA-1",
    meta: { resubmitted: true, sealedPrevious: { ia: "v1.OLD-A", ib: "v1.OLD-B" }, previousAt: min(2).toISOString() },
  }),
  log({ at: min(4), event: "BALLOT_CAST", ip: "185.112.33.9", userAgent: "UA-1", meta: { channel: "ONLINE" } }),
  log({ at: min(5), event: "VOTER_VIEWED", actorId: "p-admin", meta: { actorName: "کیوان مرادی" } }),
];

beforeAll(async () => {
  keyA = await generateInspectorKeyPair();
  keyB = await generateInspectorKeyPair();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.electionVoter.findUnique.mockResolvedValue(voter());
  mockDb.person.findUnique.mockResolvedValue({
    IdNumber: "09368120045",
    phoneOne: "09368120045",
    phoneTwo: null,
  });
  mockDb.electionInspector.findMany.mockResolvedValue([
    { id: "ia", personName: "مهناز کریمی" },
    { id: "ib", personName: "داوود فرهمند" },
  ]);
  mockDb.electionVoter.findMany.mockResolvedValue([]);
  mockDb.electionAccessLog.create.mockResolvedValue({});
  mockDb.electionAccessLog.findMany.mockImplementation(async ({ where }) => {
    if (where.event === "LINKS_EXPORTED") return [];
    if (where.voterId === "v1") return ROWS;
    return []; // the report and the related voters
  });
});

const logged = (event: string) =>
  mockDb.electionAccessLog.create.mock.calls.map((c) => c[0].data).filter((d) => d.event === event);

describe("the voter record", () => {
  it("logs every admin view as VOTER_VIEWED, and holds no sealed value, token or check", async () => {
    const record = await viewVoterRecord({ electionId: "e1", voterId: "v1" }, { kind: "ADMIN" }, admin, now);
    expect(logged("VOTER_VIEWED")).toEqual([
      {
        electionId: "e1",
        voterId: "v1",
        event: "VOTER_VIEWED",
        actorId: "p-admin",
        meta: { actorName: "کیوان مرادی", personName: "فرهاد زمانی" },
      },
    ]);
    expect(record.inspector).toBeNull();
    const text = JSON.stringify(record);
    for (const secret of ["SEALED", "OLD-A", "BALLOT-CHECK", "HASH-OF-TOKEN", "CIPHER-OF-TOKEN", "sealedPrevious"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("shows the owner, the link, the vote and the evidence's date and count", async () => {
    const record = await viewVoterRecord({ electionId: "e1", voterId: "v1" }, { kind: "ADMIN" }, admin, now);
    expect(record.owner).toMatchObject({ idOnFile: "09368120045", idOnFileKind: "PHONE", weight: 1 });
    expect(record.link).toMatchObject({ status: "VOTED", canSend: false, tokenVersion: 1 });
    expect(record.vote).toMatchObject({ channel: "ONLINE", counts: true, castCity: "Tehran", staffName: null });
    expect(record.evidence).toEqual({ at: min(3), submissions: 1 });
    expect(record.timeline.map((t) => t.event)).toEqual(["LINK_OPENED", "IDENTITY_SUBMITTED", "BALLOT_CAST"]);
    expect(record.timeline[0]).toMatchObject({
      ip: "185.112.33.9",
      device: "Android 13 · Chrome · SM-A325F",
      language: "fa-IR",
      timeZone: "Asia/Tehran",
    });
    expect(record.linkHistory.map((h) => [h.event, h.actorName])).toEqual([["LINK_COPIED", "کیوان مرادی"]]);
    expect(record.views.count).toBe(1);
  });

  it("gives an inspector only their own copy of the ballot link", async () => {
    const record = await viewVoterRecord(
      { electionId: "e1", voterId: "v1" },
      { kind: "INSPECTOR", inspector },
      inspectorPerson,
      now
    );
    expect(record.inspector).toEqual({
      inspectorId: "ia",
      sealedBallot: "v1.SEALED-BALLOT-A",
      ballotCheck: "BALLOT-CHECK-HEX",
      canAnnul: true,
      canRestore: false,
      restoreBlocked: null,
    });
    expect(JSON.stringify(record)).not.toContain("SEALED-BALLOT-B");
    expect(JSON.stringify(record)).not.toContain("SEALED-EVIDENCE");
    expect(logged("VOTER_VIEWED")[0]).toMatchObject({
      actorId: "p-insp",
      meta: { inspectorId: "ia" },
    });
  });

  it("offers to annul a vote cast after an annulment with a revote, and lists that annulment", async () => {
    // The revote cleared the annulment from the row; the BALLOT_CAST of the
    // new vote carries it.
    const earlier = { annulledAt: min(1).toISOString(), annulledBy: "ib", annulReason: "x".repeat(12) };
    mockDb.electionAccessLog.findMany.mockImplementation(async ({ where }) => {
      if (where.event === "LINKS_EXPORTED") return [];
      if (where.voterId === "v1") {
        return [
          ...ROWS.slice(0, 3),
          log({ at: min(4), event: "BALLOT_CAST", meta: { channel: "ONLINE", earlierAnnulment: earlier } }),
        ];
      }
      return [];
    });
    const record = await viewVoterRecord(
      { electionId: "e1", voterId: "v1" },
      { kind: "INSPECTOR", inspector },
      inspectorPerson,
      now
    );
    expect(record.annulment).toBeNull();
    expect(record.vote).toMatchObject({ counts: true });
    expect(record.inspector).toMatchObject({ canAnnul: true, canRestore: false, restoreBlocked: null });
    expect(record.earlierAnnulments).toEqual([
      { at: min(1), byName: "داوود فرهمند", reason: "x".repeat(12) },
    ]);
    expect(record.timeline.find((e) => e.event === "BALLOT_CAST")?.details).toContain(
      "رأی مجدد پس از ابطال"
    );
  });

  it("offers a restore of the annulment on the row, and says why not once voting is closed", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(
      voter({ annulledAt: min(30), annulledBy: "ib", annulReason: "x".repeat(12), revoteAllowed: false })
    );
    let record = await viewVoterRecord({ electionId: "e1", voterId: "v1" }, { kind: "INSPECTOR", inspector }, inspectorPerson, now);
    expect(record.inspector).toMatchObject({ canAnnul: false, canRestore: true, restoreBlocked: null });
    expect(record.annulment).toMatchObject({ byName: "داوود فرهمند", revoteAllowed: false });

    for (const status of ["CLOSED", "PUBLISHED"]) {
      mockDb.electionVoter.findUnique.mockResolvedValue(
        voter({ annulledAt: min(30), election: { ...election, status } })
      );
      record = await viewVoterRecord({ electionId: "e1", voterId: "v1" }, { kind: "INSPECTOR", inspector }, inspectorPerson, now);
      expect(record.inspector).toMatchObject({ canAnnul: false, canRestore: false, restoreBlocked: "STATUS" });
    }
  });

  it.each(["CLOSED", "PUBLISHED"])("offers no annul once the election is %s", async (status) => {
    mockDb.electionVoter.findUnique.mockResolvedValue(voter({ election: { ...election, status } }));
    const record = await viewVoterRecord(
      { electionId: "e1", voterId: "v1" },
      { kind: "INSPECTOR", inspector },
      inspectorPerson,
      now
    );
    expect(record.inspector).toMatchObject({ canAnnul: false, canRestore: false, restoreBlocked: null });
  });

  it("refuses a voter of another election, and an inspector of another election", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(voter({ electionId: "e2" }));
    await expect(
      viewVoterRecord({ electionId: "e1", voterId: "v1" }, { kind: "ADMIN" }, admin)
    ).rejects.toThrow(errorMSG.voterNotFound);
    await expect(
      viewVoterRecord(
        { electionId: "e1", voterId: "v1" },
        { kind: "INSPECTOR", inspector: { id: "ix", electionId: "e2" } },
        inspectorPerson
      )
    ).rejects.toThrow(errorMSG.notElectionInspector);
    expect(logged("VOTER_VIEWED")).toEqual([]);
  });
});

describe("related voters", () => {
  it("finds others by IP, and marks the same IP and user agent as the same device", async () => {
    mockDb.electionAccessLog.findMany.mockImplementation(async ({ where }) => {
      if (where.voterId === "v1") {
        return [
          { ip: "185.112.33.9", userAgent: "UA-1" },
          { ip: "5.200.71.4", userAgent: "UA-2" },
        ];
      }
      expect(where).toMatchObject({ actorId: null, ip: { in: ["185.112.33.9", "5.200.71.4"] }, voterId: { not: "v1" } });
      return [
        { voterId: "v3", event: "LINK_OPENED", at: min(1), ip: "185.112.33.9", userAgent: "UA-9" },
        { voterId: "v2", event: "BALLOT_CAST", at: min(6), ip: "185.112.33.9", userAgent: "UA-1" },
      ];
    });
    mockDb.electionVoter.findMany.mockResolvedValue([
      { id: "v2", personName: "ژاله نوروزی", plaques: [126] },
      { id: "v3", personName: "رامین اکبری", plaques: [404] },
    ]);
    const related = await relatedVoters("e1", "v1");
    expect(related.map((r) => [r.id, r.sameDevice])).toEqual([
      ["v2", true],
      ["v3", false],
    ]);
  });

  it("is empty when the voter never used a link", async () => {
    mockDb.electionAccessLog.findMany.mockResolvedValue([]);
    expect(await relatedVoters("e1", "v1")).toEqual([]);
  });
});

describe("referral to the inspectors", () => {
  it("sets the referral fields and logs VOTER_REFERRED with the note", async () => {
    mockDb.electionVoter.update.mockResolvedValue({});
    const note = "رأی ۳ دقیقه پس از کپی لینک";
    await expect(referVoter({ electionId: "e1", voterId: "v1", note }, admin, now)).resolves.toEqual({
      message: successMSG.voterReferred,
    });
    expect(mockDb.electionVoter.update).toHaveBeenCalledWith({
      where: { id: "v1" },
      data: { referredAt: now, referredBy: "p-admin", referNote: note },
    });
    expect(logged("VOTER_REFERRED")[0]).toMatchObject({
      voterId: "v1",
      actorId: "p-admin",
      meta: { actorName: "کیوان مرادی", note },
    });
  });

  it("needs a note", async () => {
    await expect(referVoter({ electionId: "e1", voterId: "v1", note: " " }, admin)).rejects.toThrow(
      errorMSG.referNoteRequired
    );
    expect(mockDb.electionVoter.update).not.toHaveBeenCalled();
  });

  it.each(["CLOSED", "PUBLISHED", "CANCELLED"])(
    "is refused once the election is %s: an inspector could no longer annul",
    async (status) => {
      mockDb.electionVoter.findUnique.mockResolvedValue(voter({ election: { ...election, status } }));
      await expect(
        referVoter({ electionId: "e1", voterId: "v1", note: "یادداشت" }, admin)
      ).rejects.toThrow(errorMSG.referOnlyAfterOpen);
      expect(mockDb.electionVoter.update).not.toHaveBeenCalled();
      expect(logged("VOTER_REFERRED")).toEqual([]);
    }
  );

  it("is allowed while OPEN, even past the closing time before an admin closes it", async () => {
    mockDb.electionVoter.update.mockResolvedValue({});
    mockDb.electionVoter.findUnique.mockResolvedValue(
      voter({ election: { ...election, closesAt: new Date(now.getTime() - hour) } })
    );
    await expect(
      referVoter({ electionId: "e1", voterId: "v1", note: "یادداشت" }, admin, now)
    ).resolves.toEqual({ message: successMSG.voterReferred });
  });
});

describe("identity evidence for an inspector", () => {
  it("returns only the inspector's own sealed copies, current and earlier, and logs EVIDENCE_OPENED", async () => {
    mockDb.electionAccessLog.findMany.mockResolvedValue([
      { event: "IDENTITY_SUBMITTED", at: min(3), meta: { sealedPrevious: { ia: "v1.OLD-A", ib: "v1.OLD-B" } } },
      { event: "IDENTITY_SUBMITTED", at: min(2), meta: { resubmitted: false } },
      {
        event: "VOTE_ANNULLED",
        at: min(30),
        meta: { moved: { evidence: { ia: "v1.MOVED-A", ib: "v1.MOVED-B" } } },
      },
      // The same box twice (moved, then kept again): listed once.
      { event: "VOTE_RESTORED", at: min(40), meta: { sealedPrevious: { ia: "v1.MOVED-A" } } },
    ]);
    const { copies } = await openEvidence({ electionId: "e1", voterId: "v1" }, inspector, inspectorPerson);
    expect(copies).toEqual([
      { sealed: "v1.SEALED-EVIDENCE-A", current: true, at: min(3) },
      { sealed: "v1.OLD-A", current: false, at: min(3) },
      { sealed: "v1.MOVED-A", current: false, at: min(30) },
    ]);
    const [row] = logged("EVIDENCE_OPENED");
    expect(row).toMatchObject({ voterId: "v1", actorId: "p-insp", meta: { inspectorId: "ia", copies: 3 } });
    expect(JSON.stringify(row)).not.toMatch(/SEALED|OLD-A|MOVED-A/);
  });

  it("refuses when there is nothing to open, without logging", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(voter({ evidence: null, evidenceAt: null }));
    mockDb.electionAccessLog.findMany.mockResolvedValue([]);
    await expect(
      openEvidence({ electionId: "e1", voterId: "v1" }, inspector, inspectorPerson)
    ).rejects.toThrow(errorMSG.evidenceNone);
    expect(logged("EVIDENCE_OPENED")).toEqual([]);
  });

  it("opens in the browser what the server sealed, and only with the right key", async () => {
    const first = online("09368120045", min(2));
    const second = online("0072483318", min(3));
    const sealed = (payload: object) =>
      sealForInspectors(
        [
          { id: "ia", publicKey: keyA.publicKeyJwk },
          { id: "ib", publicKey: keyB.publicKeyJwk },
        ],
        payload
      );
    const current = sealed(second);
    const earlier = sealed(first);
    const copies = [
      { sealed: current.ia, current: true, at: min(3) },
      { sealed: earlier.ia, current: false, at: min(3) },
      { sealed: earlier.ib, current: false, at: min(3) }, // someone else's copy
    ];
    const { opened, failed } = await openEvidenceCopies(keyA.privateKeyJwk, copies);
    expect(failed).toBe(1);
    expect(opened.map((o) => o.evidence)).toEqual([second, first]);
    expect(sameOnlineValues(opened[0].evidence, opened[1].evidence)).toBe(false);
  });

  it("logs the review with the result and note only", async () => {
    await expect(
      reviewEvidence(
        { electionId: "e1", voterId: "v1", result: "MISMATCH", note: "مالک گفت خودش نبوده" },
        inspector,
        inspectorPerson
      )
    ).resolves.toEqual({ message: successMSG.evidenceReviewed });
    expect(logged("EVIDENCE_REVIEWED")[0]).toEqual({
      electionId: "e1",
      voterId: "v1",
      event: "EVIDENCE_REVIEWED",
      actorId: "p-insp",
      meta: {
        actorName: "مهناز کریمی",
        inspectorId: "ia",
        personName: "فرهاد زمانی",
        result: "MISMATCH",
        note: "مالک گفت خودش نبوده",
      },
    });
    await expect(
      reviewEvidence({ electionId: "e1", voterId: "v1", result: "MAYBE" as never }, inspector, inspectorPerson)
    ).rejects.toThrow(errorMSG.evidenceResultRequired);
  });

  it("tells a note or reason that repeats an opened value, in any digits", () => {
    const opened = [{ evidence: online("0072483318", min(3)), current: true, at: null }];
    expect(mentionsEvidence("کد ملی ۰۰۷۲۴۸۳۳۱۸ بود", opened)).toBe(true);
    expect(mentionsEvidence("متولد 1360/01/01", opened)).toBe(true);
    expect(mentionsEvidence("با کارت ملی مالک جور نیست", opened)).toBe(false);
  });
});

describe("the national ID on file", () => {
  it.each([
    ["0072483318", "NATIONAL_ID"],
    ["۰۰۷۲۴۸۳۳۱۸", "NATIONAL_ID"],
    ["09368120045", "PHONE"],
    ["02166452210", "PHONE"],
    ["+98 936 812 0045", "PHONE"],
    ["12345", "OTHER"],
  ])("reads %p as %p", (value, kind) => {
    expect(onFileIdKind(value)).toBe(kind);
  });

  it("compares national IDs by their digits", () => {
    expect(sameNationalId("۰۰۷۲۴۸۳۳۱۸", "0072483318")).toBe(true);
    expect(sameNationalId("0072483318", "0072483319")).toBe(false);
    expect(sameNationalId("", "")).toBe(false);
  });
});

describe("the inspector's voter list", () => {
  it("puts referrals first, newest on top, and shows a revote by its new link", async () => {
    mockDb.election.findUnique.mockResolvedValue({ status: "OPEN" });
    const base = {
      weight: 1,
      plaques: [1],
      lastSentAt: null,
      firstOpenedAt: null,
      votedAt: null,
      channel: null,
      annulledAt: null,
      revoteAllowed: false,
      proxyName: null,
      referredAt: null,
      referNote: null,
    };
    mockDb.electionVoter.findMany.mockResolvedValue([
      { ...base, id: "a", personName: "الف", votedAt: min(1), channel: "ONLINE" },
      { ...base, id: "b", personName: "ب", referredAt: min(10), referNote: "اول" },
      { ...base, id: "c", personName: "پ", annulledAt: min(20), revoteAllowed: true },
      { ...base, id: "d", personName: "ت", votedAt: min(1), annulledAt: min(20), referredAt: min(30) },
    ]);
    mockDb.electionAccessLog.findMany.mockResolvedValue([
      { voterId: "b", meta: { actorName: "کیوان مرادی" } },
      { voterId: "d", meta: { actorName: "سمیرا احمدی" } },
    ]);
    const { rows, totals } = await listInspectorVoters("e1");
    expect(rows.map((r) => [r.id, r.status, r.voted, r.annulled])).toEqual([
      ["d", "ANNULLED", false, true],
      ["b", "NOT_SENT", false, false],
      ["a", "VOTED", true, false],
      ["c", "NOT_SENT", false, true],
    ]);
    expect(rows[0].referral).toMatchObject({ byName: "سمیرا احمدی" });
    expect(totals).toEqual({ voters: 4, voted: 1, annulled: 2, referred: 2 });
  });

  it("is refused for a draft", async () => {
    mockDb.election.findUnique.mockResolvedValue({ status: "DRAFT" });
    await expect(listInspectorVoters("e1")).rejects.toThrow(errorMSG.electionNotStarted);
  });
});
