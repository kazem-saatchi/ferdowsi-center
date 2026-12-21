import { db } from "@/lib/db";
import { submitIdentity } from "@/server/elections/voting";
import { generateInspectorKeyPair, InspectorKeyPair, openSealed } from "@/lib/election/sealOpen";
import { identitySchema } from "@/schema/electionSchema";
import { normalizeNationalId } from "@/components/election/voter/IdentityStep";
import type { RequestDevice } from "@/server/elections/device";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));
// IdentityStep is a client component; only its pure helper is used here.
jest.mock("@/app/api/actions/election/submitIdentity", () => jest.fn());

const mockDb = db as unknown as DbMock;
const now = new Date("2027-01-06T09:00:00Z");
const SESSION = "thisSessionAAAAAAAAAAA";
const voter = { id: "v1", electionId: "e1", tokenVersion: 1, votedAt: null, sessionId: SESSION };
const device: RequestDevice = {
  ip: "5.160.12.9",
  userAgent: "Mozilla/5.0 (Linux; Android 10; K) Chrome/124.0.0.0 Mobile",
  acceptLanguage: "fa-IR",
  country: "IR",
  city: "Tehran",
  model: null,
  platform: null,
  platformVersion: null,
};
const NATIONAL_ID = "0012354718";
const form = {
  nationalId: "۰۰۱۲۳۵۴۷۱۸",
  birthDate: { year: 1358, month: 7, day: 14 },
  declared: true as const,
  browser: { timeZone: "Asia/Tehran", screen: "393x873@2.75" },
};

let a: InspectorKeyPair;
let b: InspectorKeyPair;

beforeAll(async () => {
  a = await generateInspectorKeyPair();
  b = await generateInspectorKeyPair();
});

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.electionInspector.findMany.mockResolvedValue([
    { id: "ia", publicKey: a.publicKeyJwk },
    { id: "ib", publicKey: b.publicKeyJwk },
  ]);
  mockDb.electionVoter.findUnique.mockResolvedValue({ evidence: null, evidenceAt: null });
  mockDb.electionVoter.updateMany.mockResolvedValue({ count: 1 });
  mockDb.electionAccessLog.create.mockResolvedValue({});
});

const stored = () => mockDb.electionVoter.updateMany.mock.calls[0][0].data;
const logged = () => mockDb.electionAccessLog.create.mock.calls[0][0].data;

describe("the identity step", () => {
  it("seals what was entered once per inspector, each opening only with its own key", async () => {
    await submitIdentity(form, voter, device, now);
    const { evidence, evidenceAt } = stored();
    expect(Object.keys(evidence).sort()).toEqual(["ia", "ib", "session"]);
    expect(evidenceAt).toBe(now);
    const expected = {
      kind: "ONLINE",
      nationalId: NATIONAL_ID,
      birthDate: "1358/07/14",
      declaredAt: now.toISOString(),
    };
    await expect(openSealed(a.privateKeyJwk, evidence.ia)).resolves.toEqual(expected);
    await expect(openSealed(b.privateKeyJwk, evidence.ib)).resolves.toEqual(expected);
    await expect(openSealed(a.privateKeyJwk, evidence.ib)).rejects.toThrow();
  });

  it("stores this voting session's id next to the sealed boxes, so only it can vote on them", async () => {
    await submitIdentity(form, voter, device, now);
    expect(stored().evidence.session).toBe(SESSION);
    await submitIdentity(form, { ...voter, sessionId: "otherSessionBBBBBBBBBB" }, device, now);
    expect(mockDb.electionVoter.updateMany.mock.calls[1][0].data.evidence.session).toBe(
      "otherSessionBBBBBBBBBB"
    );
  });

  it("writes only to a voter who has not voted, on the same link", async () => {
    await submitIdentity(form, voter, device, now);
    expect(mockDb.electionVoter.updateMany.mock.calls[0][0].where).toEqual({
      id: "v1",
      votedAt: null,
      tokenVersion: 1,
    });
  });

  it("stores and logs nothing in the clear, and prints nothing", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) =>
      jest.spyOn(console, m).mockImplementation(() => undefined)
    );
    const result = await submitIdentity(form, voter, device, now);
    const everything = JSON.stringify([
      mockDb.electionVoter.updateMany.mock.calls,
      mockDb.electionAccessLog.create.mock.calls,
      result,
      spies.map((s) => s.mock.calls),
    ]);
    for (const secret of [NATIONAL_ID, "۰۰۱۲۳۵۴۷۱۸", "1358/07/14", "۱۳۵۸"]) {
      expect(everything).not.toContain(secret);
    }
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });

  it("logs IDENTITY_SUBMITTED with the device, time zone and screen", async () => {
    await submitIdentity(form, voter, device, now);
    expect(logged()).toMatchObject({
      electionId: "e1",
      voterId: "v1",
      event: "IDENTITY_SUBMITTED",
      ip: "5.160.12.9",
      city: "Tehran",
      meta: { resubmitted: false, timeZone: "Asia/Tehran", screen: "393x873@2.75" },
    });
  });

  it("on a resubmit keeps the earlier entry, still sealed, in the log", async () => {
    const earlier = { ia: "v1.old-a", ib: "v1.old-b" };
    const earlierAt = new Date("2027-01-06T08:00:00Z");
    mockDb.electionVoter.findUnique.mockResolvedValue({ evidence: earlier, evidenceAt: earlierAt });
    await submitIdentity(form, voter, device, now);
    expect(logged().meta).toMatchObject({
      resubmitted: true,
      sealedPrevious: earlier,
      previousAt: earlierAt.toISOString(),
    });
    expect(stored().evidence).not.toEqual(earlier);
  });

  it("accepts a number that is not 10 digits, with spaces and dashes dropped", async () => {
    await submitIdentity({ ...form, nationalId: "۰۹۳۵ ۲۲۰-۷۷۱۴" }, voter, device, now);
    const opened = await openSealed<{ nationalId: string }>(a.privateKeyJwk, stored().evidence.ia);
    expect(opened.nationalId).toBe("09352207714");
  });

  it.each([
    ["an empty national ID", { nationalId: "  " }, errorMSG.nationalIdRequired],
    ["letters in the national ID", { nationalId: "12ab" }, errorMSG.nationalIdInvalid],
    ["no date of birth", { birthDate: undefined }, errorMSG.birthDateRequired],
    ["a 31st of Mehr", { birthDate: { year: 1358, month: 7, day: 31 } }, errorMSG.birthDateInvalid],
    ["a month 13", { birthDate: { year: 1358, month: 13, day: 1 } }, errorMSG.birthDateInvalid],
    ["no declaration", { declared: false }, errorMSG.declarationRequired],
  ])("refuses %s, storing nothing", async (_what, change, message) => {
    await expect(
      submitIdentity({ ...form, ...change } as typeof form, voter, device, now)
    ).rejects.toThrow(message);
    expect(mockDb.electionVoter.updateMany).not.toHaveBeenCalled();
  });

  it("does not repeat a wrong national ID in its message", async () => {
    await expect(
      submitIdentity({ ...form, nationalId: "98765abc" }, voter, device, now)
    ).rejects.toThrow(expect.objectContaining({ message: expect.not.stringContaining("98765") }));
  });

  it("is refused after the vote", async () => {
    await expect(
      submitIdentity(form, { ...voter, votedAt: new Date() }, device, now)
    ).rejects.toThrow(errorMSG.alreadyVoted);
    mockDb.electionVoter.updateMany.mockResolvedValue({ count: 0 });
    await expect(submitIdentity(form, voter, device, now)).rejects.toThrow(errorMSG.alreadyVoted);
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it("drops a time zone or screen that does not look right, without refusing", () => {
    const parsed = identitySchema.parse({
      ...form,
      browser: { timeZone: "<b>x</b>", screen: "huge" },
    });
    expect(parsed.browser).toEqual({});
  });
});

describe("the national ID field", () => {
  it("normalises Persian and Arabic digits and drops separators, as the server does", () => {
    expect(normalizeNationalId("۰۰۱۲-۳۵۴ ۷۱۸")).toBe("0012354718");
    expect(normalizeNationalId("٠٠١٢٣٥٤٧١٨")).toBe("0012354718");
  });
});
