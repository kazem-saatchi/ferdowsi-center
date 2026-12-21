import { db } from "@/lib/db";
import {
  addCandidate,
  alphabeticalIds,
  deleteCandidate,
  updateCandidate,
  withdrawCandidate,
} from "@/server/elections/candidates";
import { parseMandate } from "@/lib/election/mandate";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));
jest.mock("@/utils/hashPassword", () => ({
  hashPassword: jest.fn(async (p: string) => `hash:${p}`),
  comparePassword: jest.fn(async (p: string, h: string) => h === `hash:${p}`),
}));

const mockDb = db as unknown as DbMock;
const actor = { id: "admin-1", firstName: "سمیرا", lastName: "احمدی" };
const draftRace = { id: "r1", electionId: "e1", title: "هیئت مدیره", election: { id: "e1", status: "DRAFT" } };
const mandate = { date: "۱۰ دی ۱۴۰۵", signer: "حسین کاویانی", archived: true };

const ownerStands = { raceId: "r1", ownerId: "o1", kind: "OWNER" as const, bio: "", statement: "" };
const repStands = {
  ...ownerStands,
  kind: "REPRESENTATIVE" as const,
  representativeId: "rep1",
  mandate,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.electionRace.findUnique.mockResolvedValue(draftRace);
  mockDb.shop.findMany.mockResolvedValue([
    { plaque: 213, ownerName: "حسین کاویانی" },
    { plaque: 212, ownerName: "حسین کاویانی" },
  ]);
  mockDb.electionCandidate.findUnique.mockResolvedValue(null);
  mockDb.electionCandidate.findFirst.mockResolvedValue(null);
  mockDb.electionCandidate.findMany.mockResolvedValue([]);
  mockDb.electionInspector.findMany.mockResolvedValue([]);
  mockDb.person.findUnique.mockImplementation(async ({ where }: { where: { id?: string } }) =>
    where.id === "rep1" ? { id: "rep1", firstName: "فرزانه", lastName: "کاویانی" } : null
  );
  mockDb.person.findMany.mockResolvedValue([]);
  mockDb.electionCandidate.create.mockImplementation(async ({ data }) => ({ id: "c-new", ...data }));
});

describe("adding a candidate", () => {
  it("adds an owner standing themself, with their plaques and name", async () => {
    await addCandidate(ownerStands, actor);
    expect(mockDb.electionCandidate.create.mock.calls[0][0].data).toMatchObject({
      raceId: "r1",
      ownerId: "o1",
      ownerName: "حسین کاویانی",
      personId: "o1",
      personName: "حسین کاویانی",
      isRepresentative: false,
      plaques: [213, 212],
      mandateInfo: null,
    });
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data.event).toBe("CANDIDATE_ADDED");
  });

  it("refuses a second candidate for the same owner in the same race", async () => {
    mockDb.electionCandidate.findUnique.mockResolvedValue({ id: "c1" });
    await expect(addCandidate(ownerStands, actor)).rejects.toThrow(errorMSG.candidateDuplicateOwner);
    expect(mockDb.electionCandidate.findUnique).toHaveBeenCalledWith({
      where: { raceId_ownerId: { raceId: "r1", ownerId: "o1" } },
      select: { id: true },
    });
    expect(mockDb.electionCandidate.create).not.toHaveBeenCalled();
  });

  it("refuses an owner with no active STORE or OFFICE unit", async () => {
    mockDb.shop.findMany.mockResolvedValue([]);
    await expect(addCandidate(ownerStands, actor)).rejects.toThrow(errorMSG.candidateOwnerNotVoter);
  });

  it("refuses an inspector of this election as candidate", async () => {
    mockDb.electionInspector.findMany.mockResolvedValue([{ personId: "o1" }]);
    await expect(addCandidate(ownerStands, actor)).rejects.toThrow(errorMSG.candidateIsInspector);
    expect(mockDb.electionCandidate.create).not.toHaveBeenCalled();
  });

  it("refuses an inspector of this election as representative", async () => {
    mockDb.electionInspector.findMany.mockResolvedValue([{ personId: "rep1" }]);
    await expect(addCandidate(repStands, actor)).rejects.toThrow(errorMSG.candidateIsInspector);
    expect(mockDb.electionInspector.findMany).toHaveBeenCalledWith({
      where: { electionId: "e1", personId: { in: ["o1", "rep1"] } },
      select: { personId: true },
    });
  });

  it("refuses a representative put forward by an owner who inspects this election", async () => {
    mockDb.electionInspector.findMany.mockResolvedValue([{ personId: "o1" }]);
    await expect(addCandidate(repStands, actor)).rejects.toThrow(
      errorMSG.candidateOwnerIsInspector
    );
  });

  it.each([
    ["no mandate", { mandate: undefined }, errorMSG.mandateRequired],
    ["no date", { mandate: { ...mandate, date: " " } }, errorMSG.mandateRequired],
    ["no signer", { mandate: { ...mandate, signer: "" } }, errorMSG.mandateRequired],
    ["the original not filed", { mandate: { ...mandate, archived: false } }, errorMSG.mandateNotArchived],
  ])("refuses a representative with %s", async (_what, change, message) => {
    await expect(addCandidate({ ...repStands, ...change }, actor)).rejects.toThrow(message);
    expect(mockDb.electionCandidate.create).not.toHaveBeenCalled();
  });

  it("refuses a representative with neither a person nor a new one", async () => {
    await expect(
      addCandidate({ ...repStands, representativeId: undefined }, actor)
    ).rejects.toThrow(errorMSG.representativeRequired);
  });

  it("refuses a representative already representing another owner", async () => {
    mockDb.electionCandidate.findFirst
      .mockResolvedValueOnce(null) // not in this race yet
      .mockResolvedValueOnce({ id: "c-other" }); // representative elsewhere
    await expect(addCandidate(repStands, actor)).rejects.toThrow(errorMSG.representativeTaken);
  });

  it("stores the mandate letter's typed details for a representative", async () => {
    await addCandidate({ ...repStands, mandate: { ...mandate, number: "۱۲" } }, actor);
    const data = mockDb.electionCandidate.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ personId: "rep1", personName: "فرزانه کاویانی", isRepresentative: true });
    expect(parseMandate(data.mandateInfo)).toEqual({ ...mandate, number: "۱۲", archived: true });
  });

  it("creates a new representative as a USER with the phone as first password", async () => {
    mockDb.person.create.mockResolvedValue({ id: "new-rep" });
    await addCandidate(
      {
        ...repStands,
        representativeId: undefined,
        newRepresentative: {
          firstName: "رضا",
          lastName: "نوری",
          IdNumber: "۰۰۱۲۳۴۵۶۷۸",
          phoneOne: "۹۱۲۱۱۱۲۲۳۳",
        },
      },
      actor
    );
    expect(mockDb.person.create).toHaveBeenCalledWith({
      data: {
        IdNumber: "0012345678",
        firstName: "رضا",
        lastName: "نوری",
        phoneOne: "09121112233",
        password: "hash:09121112233",
        role: "USER",
      },
    });
    expect(mockDb.electionCandidate.create.mock.calls[0][0].data).toMatchObject({
      personId: "new-rep",
      personName: "رضا نوری",
    });
  });

  it("refuses a new representative whose national ID is already on file", async () => {
    mockDb.person.findUnique.mockResolvedValue({ id: "someone" });
    await expect(
      addCandidate(
        {
          ...repStands,
          representativeId: undefined,
          newRepresentative: { firstName: "رضا", lastName: "نوری", IdNumber: "0012345678", phoneOne: "09121112233" },
        },
        actor
      )
    ).rejects.toThrow(errorMSG.representativeIdExists);
    expect(mockDb.person.create).not.toHaveBeenCalled();
  });

  it("is refused once the election is open", async () => {
    mockDb.electionRace.findUnique.mockResolvedValue({
      ...draftRace,
      election: { id: "e1", status: "OPEN" },
    });
    await expect(addCandidate(ownerStands, actor)).rejects.toThrow(errorMSG.electionNotDraft);
  });
});

describe("editing and deleting", () => {
  const candidate = { id: "c1", raceId: "r1", isRepresentative: true, personName: "فرزانه کاویانی", ownerName: "حسین کاویانی", mandateInfo: null };

  it("are refused once the election is open", async () => {
    mockDb.electionCandidate.findUnique.mockResolvedValue(candidate);
    mockDb.electionRace.findUnique.mockResolvedValue({ ...draftRace, election: { id: "e1", status: "OPEN" } });
    await expect(updateCandidate({ id: "c1", bio: "x", mandate }, actor)).rejects.toThrow(
      errorMSG.electionNotDraft
    );
    await expect(deleteCandidate({ id: "c1" }, actor)).rejects.toThrow(errorMSG.electionNotDraft);
    expect(mockDb.electionCandidate.update).not.toHaveBeenCalled();
    expect(mockDb.electionCandidate.delete).not.toHaveBeenCalled();
  });

  it("keep a representative's mandate details required", async () => {
    mockDb.electionCandidate.findUnique.mockResolvedValue(candidate);
    await expect(updateCandidate({ id: "c1", bio: "x" }, actor)).rejects.toThrow(
      errorMSG.mandateRequired
    );
  });
});

describe("withdrawing", () => {
  const candidate = { id: "c1", raceId: "r1", personName: "کامران شفیعی", withdrawn: false, race: { electionId: "e1" } };

  it("works only while the election is open, and is logged", async () => {
    mockDb.electionCandidate.findUnique.mockResolvedValue(candidate);
    mockDb.election.findUnique.mockResolvedValue({ id: "e1", status: "OPEN" });
    mockDb.electionCandidate.updateMany.mockResolvedValue({ count: 1 });
    await withdrawCandidate({ id: "c1", reason: "نامه‌ی کتبی انصراف" }, actor);
    expect(mockDb.electionCandidate.updateMany).toHaveBeenCalledWith({
      where: { id: "c1", withdrawn: false },
      data: { withdrawn: true, withdrawnAt: expect.any(Date) },
    });
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data).toMatchObject({
      event: "CANDIDATE_WITHDRAWN",
      meta: { candidateId: "c1", reason: "نامه‌ی کتبی انصراف" },
    });
  });

  it.each(["DRAFT", "CLOSED", "PUBLISHED", "CANCELLED"])("is refused while %s", async (status) => {
    mockDb.electionCandidate.findUnique.mockResolvedValue(candidate);
    mockDb.election.findUnique.mockResolvedValue({ id: "e1", status });
    await expect(withdrawCandidate({ id: "c1", reason: "دلیل کافی" }, actor)).rejects.toThrow(
      errorMSG.withdrawOnlyOpen
    );
    expect(mockDb.electionCandidate.updateMany).not.toHaveBeenCalled();
  });

  it("is refused twice", async () => {
    mockDb.electionCandidate.findUnique.mockResolvedValue({ ...candidate, withdrawn: true });
    mockDb.election.findUnique.mockResolvedValue({ id: "e1", status: "OPEN" });
    await expect(withdrawCandidate({ id: "c1", reason: "دلیل کافی" }, actor)).rejects.toThrow(
      errorMSG.candidateAlreadyWithdrawn
    );
  });

  it("needs a reason", async () => {
    await expect(withdrawCandidate({ id: "c1", reason: "" }, actor)).rejects.toThrow(
      errorMSG.withdrawReasonRequired
    );
  });
});

describe("ballot order", () => {
  it("is alphabetical by surname by default", () => {
    expect(
      alphabeticalIds([
        { id: "k", key: "کاویانی حسین" },
        { id: "a", key: "اسدی ابراهیم" },
        { id: "t", key: "توکلی پریسا" },
      ])
    ).toEqual(["a", "t", "k"]);
  });

  it("puts a newcomer in alphabetical place while the order is still the default", async () => {
    mockDb.electionCandidate.findMany.mockResolvedValue([
      { id: "a", personId: "pa", personName: "ابراهیم اسدی", sortOrder: 1 },
      { id: "z", personId: "pz", personName: "یاسر یزدی", sortOrder: 2 },
    ]);
    mockDb.person.findMany.mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) =>
      [
        { id: "pa", firstName: "ابراهیم", lastName: "اسدی" },
        { id: "pz", firstName: "یاسر", lastName: "یزدی" },
        { id: "o1", firstName: "حسین", lastName: "کاویانی" },
      ].filter((p) => where.id.in.includes(p.id))
    );
    await addCandidate(ownerStands, actor);
    const order = mockDb.electionCandidate.update.mock.calls.map((c) => [c[0].where.id, c[0].data.sortOrder]);
    expect(order).toEqual([["a", 1], ["c-new", 2], ["z", 3]]);
  });

  it("puts a newcomer last after a manual reorder", async () => {
    mockDb.electionCandidate.findMany.mockResolvedValue([
      { id: "z", personId: "pz", personName: "یاسر یزدی", sortOrder: 1 },
      { id: "a", personId: "pa", personName: "ابراهیم اسدی", sortOrder: 2 },
    ]);
    mockDb.person.findMany.mockResolvedValue([
      { id: "pa", firstName: "ابراهیم", lastName: "اسدی" },
      { id: "pz", firstName: "یاسر", lastName: "یزدی" },
    ]);
    await addCandidate(ownerStands, actor);
    expect(mockDb.electionCandidate.create.mock.calls[0][0].data.sortOrder).toBe(3);
    expect(mockDb.electionCandidate.update).not.toHaveBeenCalled();
  });
});
