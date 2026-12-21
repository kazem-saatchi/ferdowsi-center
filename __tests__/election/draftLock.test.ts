import { db } from "@/lib/db";
import {
  lockDraftElection,
  lockElection,
  withDraftElection,
} from "@/server/elections/locks";
import {
  addRace,
  deleteRace,
  reorderRaces,
  updateElectionSettings,
  updateRace,
} from "@/server/elections/elections";
import {
  addCandidate,
  deleteCandidate,
  reorderCandidates,
  sortCandidatesAlphabetically,
  updateCandidate,
} from "@/server/elections/candidates";
import { addInspector, removeInspector, setInspectorKey } from "@/server/elections/inspectors";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));
jest.mock("@/utils/hashPassword", () => ({
  hashPassword: jest.fn(async (p: string) => `hash:${p}`),
  comparePassword: jest.fn(async (p: string, h: string) => h === `hash:${p}`),
}));

const mockDb = db as unknown as DbMock;
const tx = mockDb as unknown as Parameters<typeof lockElection>[0];
const actor = { id: "admin-1", firstName: "سمیرا", lastName: "احمدی" };
const draft = {
  id: "e1",
  title: "انتخابات",
  description: null,
  status: "DRAFT",
  weighting: "PER_UNIT",
  opensAt: new Date("2027-01-05T04:30:00Z"),
  closesAt: new Date("2027-01-12T16:30:00Z"),
  quorumPercent: 50,
  messageTemplate: null,
};
const race = { id: "r1", electionId: "e1", title: "هیئت مدیره", election: draft };
const candidate = {
  id: "c1",
  raceId: "r1",
  personId: "o1",
  personName: "حسین کاویانی",
  ownerName: "حسین کاویانی",
  isRepresentative: false,
  mandateInfo: null,
};
const inspectorRow = { id: "i1", electionId: "e1", personId: "p1", personName: "مهناز کریمی", publicKey: null };
const publicJwk = JSON.stringify({
  kty: "EC",
  crv: "P-256",
  x: Buffer.alloc(32, 1).toString("base64url"),
  y: Buffer.alloc(32, 2).toString("base64url"),
});

/** The SQL text of the n-th lock, with the bound values apart. */
function lockCall(n = 0) {
  const [strings, ...values] = mockDb.$queryRaw.mock.calls[n];
  return { sql: (strings as string[]).join("?"), values };
}

const writes = () =>
  [
    mockDb.election.update,
    mockDb.electionRace.create,
    mockDb.electionRace.update,
    mockDb.electionRace.delete,
    mockDb.electionCandidate.create,
    mockDb.electionCandidate.update,
    mockDb.electionCandidate.delete,
    mockDb.electionCandidate.deleteMany,
    mockDb.electionInspector.create,
    mockDb.electionInspector.delete,
    mockDb.electionInspector.updateMany,
    mockDb.electionAccessLog.create,
  ].flatMap((fn) => fn.mock.calls);

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.election.findUnique.mockResolvedValue(draft);
  mockDb.electionRace.findUnique.mockResolvedValue(race);
  mockDb.electionRace.findMany.mockResolvedValue([{ id: "r1" }]);
  mockDb.electionRace.aggregate.mockResolvedValue({ _max: { sortOrder: 1 } });
  mockDb.electionCandidate.findUnique.mockImplementation(async ({ where }) =>
    where.id === "c1" ? candidate : null
  );
  mockDb.electionCandidate.findFirst.mockResolvedValue(null);
  mockDb.electionCandidate.findMany.mockResolvedValue([{ id: "c1", personId: "o1", personName: "x", sortOrder: 1 }]);
  mockDb.electionCandidate.create.mockImplementation(async ({ data }) => ({ id: "c-new", ...data }));
  mockDb.electionInspector.findMany.mockResolvedValue([]);
  mockDb.electionInspector.findUnique.mockImplementation(async ({ where }) =>
    where.id === "i1" ? inspectorRow : null
  );
  mockDb.electionInspector.updateMany.mockResolvedValue({ count: 1 });
  mockDb.shop.findMany.mockResolvedValue([{ plaque: 212, ownerName: "حسین کاویانی" }]);
  mockDb.person.findUnique.mockResolvedValue({
    id: "p1",
    firstName: "مهناز",
    lastName: "کریمی",
    phoneOne: "09121234567",
    password: "hash:a-real-password",
    isActive: true,
  });
  mockDb.person.findMany.mockResolvedValue([]);
});

describe("the election row lock", () => {
  it("locks with FOR UPDATE, the election id bound as a value, never in the SQL", async () => {
    await lockElection(tx, "e1", "UPDATE");
    const { sql, values } = lockCall();
    expect(sql).toMatch(/FROM "Election" WHERE "id" = \? FOR UPDATE/);
    expect(sql).not.toContain("e1");
    expect(values).toEqual(["e1"]);
  });

  it("locks with FOR SHARE for ballots", async () => {
    await lockElection(tx, "e1", "SHARE");
    expect(lockCall().sql).toMatch(/FOR SHARE\s*$/);
  });

  it("refuses an election that does not exist", async () => {
    mockDb.$queryRaw.mockResolvedValueOnce([]);
    await expect(lockElection(tx, "nope", "UPDATE")).rejects.toThrow(errorMSG.electionNotFound);
  });

  it.each(["OPEN", "CLOSED", "PUBLISHED", "CANCELLED"])(
    "lockDraftElection refuses an election that is %s",
    async (status) => {
      mockDb.$queryRaw.mockResolvedValueOnce([{ id: "e1", status }]);
      await expect(lockDraftElection(tx, "e1")).rejects.toThrow(errorMSG.electionNotDraft);
    }
  );

  it("withDraftElection runs the write in the same transaction, after the lock", async () => {
    const write = jest.fn(async () => "done");
    await expect(withDraftElection("e1", write)).resolves.toBe("done");
    expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith(mockDb);
    expect(mockDb.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      write.mock.invocationCallOrder[0]
    );
  });

  it("withDraftElection does not run the write once the election has opened", async () => {
    mockDb.$queryRaw.mockResolvedValueOnce([{ id: "e1", status: "OPEN" }]);
    const write = jest.fn();
    await expect(withDraftElection("e1", write)).rejects.toThrow(errorMSG.electionNotDraft);
    expect(write).not.toHaveBeenCalled();
  });
});

// Every write that is allowed only while DRAFT. In each, the first read says
// DRAFT; the case is an election opened between that read and the write.
const DRAFT_WRITES: [string, () => Promise<unknown>][] = [
  [
    "updateElectionSettings",
    () =>
      updateElectionSettings(
        {
          id: "e1",
          title: "انتخابات",
          description: null,
          opensAt: draft.opensAt,
          closesAt: draft.closesAt,
          quorumPercent: 50,
          messageTemplate: null,
          weighting: "BY_AREA",
        },
        actor
      ),
  ],
  ["addRace", () => addRace({ electionId: "e1", title: "بازرس", seats: 1, alternates: 1, maxChoices: 1 }, actor)],
  ["updateRace", () => updateRace({ id: "r1", title: "بازرس", seats: 1, alternates: 1, maxChoices: 1 }, actor)],
  ["deleteRace", () => deleteRace("r1", actor)],
  ["reorderRaces", () => reorderRaces({ parentId: "e1", ids: ["r1"] })],
  ["addCandidate", () => addCandidate({ raceId: "r1", ownerId: "o1", kind: "OWNER", bio: "", statement: "" }, actor)],
  ["updateCandidate", () => updateCandidate({ id: "c1", bio: "سوابق", statement: "" }, actor)],
  ["deleteCandidate", () => deleteCandidate({ id: "c1" }, actor)],
  ["reorderCandidates", () => reorderCandidates({ parentId: "r1", ids: ["c1"] })],
  ["sortCandidatesAlphabetically", () => sortCandidatesAlphabetically("r1")],
  ["addInspector", () => addInspector({ electionId: "e1", personId: "p1" }, actor)],
  ["removeInspector", () => removeInspector({ inspectorId: "i1" }, actor)],
  [
    "setInspectorKey",
    () =>
      setInspectorKey(
        { electionId: "e1", publicKeyJwk: publicJwk },
        inspectorRow as never,
        { id: "p1", firstName: "مهناز", lastName: "کریمی" }
      ),
  ],
];

describe("DRAFT-only writes check and write under one lock", () => {
  it.each(DRAFT_WRITES)("%s locks the election before it writes", async (_name, run) => {
    await run();
    expect(mockDb.$queryRaw).toHaveBeenCalledTimes(1);
    expect(lockCall().sql).toContain("FOR UPDATE");
    expect(lockCall().values).toEqual(["e1"]);
    const firstWrite = Math.min(
      ...[
        mockDb.election.update,
        mockDb.electionRace.create,
        mockDb.electionRace.update,
        mockDb.electionRace.delete,
        mockDb.electionCandidate.create,
        mockDb.electionCandidate.update,
        mockDb.electionCandidate.delete,
        mockDb.electionInspector.create,
        mockDb.electionInspector.delete,
        mockDb.electionInspector.updateMany,
        mockDb.electionAccessLog.create,
      ].flatMap((fn) => fn.mock.invocationCallOrder)
    );
    expect(mockDb.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(firstWrite);
  });

  it.each(DRAFT_WRITES)(
    "%s writes nothing when the election opened after the first read",
    async (name, run) => {
      mockDb.$queryRaw.mockResolvedValueOnce([{ id: "e1", status: "OPEN" }]);
      await expect(run()).rejects.toThrow(
        name === "setInspectorKey" ? errorMSG.inspectorKeyOnlyDraft : errorMSG.electionNotDraft
      );
      expect(writes()).toEqual([]);
    }
  );
});
