import { db } from "@/lib/db";
import { addInspector, removeInspector } from "@/server/elections/inspectors";
import { isDefaultPassword } from "@/server/persons/password";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));
jest.mock("@/utils/hashPassword", () => ({
  hashPassword: jest.fn(async (p: string) => `hash:${p}`),
  comparePassword: jest.fn(async (p: string, h: string) => h === `hash:${p}`),
}));

const mockDb = db as unknown as DbMock;
const actor = { id: "admin-1", firstName: "سمیرا", lastName: "احمدی" };
const person = {
  id: "p1",
  firstName: "مهناز",
  lastName: "کریمی",
  phoneOne: "09121234567",
  password: "hash:a-real-password",
  isActive: true,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.election.findUnique.mockResolvedValue({ id: "e1", status: "DRAFT" });
  mockDb.person.findUnique.mockResolvedValue(person);
  mockDb.electionInspector.findUnique.mockResolvedValue(null);
  mockDb.electionCandidate.findFirst.mockResolvedValue(null);
});

describe("isDefaultPassword", () => {
  it("is true while the password is still the phone number", async () => {
    expect(await isDefaultPassword({ phoneOne: "0912", password: "hash:0912" })).toBe(true);
    expect(await isDefaultPassword({ phoneOne: "0912", password: "hash:secret" })).toBe(false);
  });
});

describe("adding an inspector", () => {
  it("adds the person with their name and logs INSPECTOR_ADDED", async () => {
    await addInspector({ electionId: "e1", personId: "p1" }, actor);
    expect(mockDb.electionInspector.create).toHaveBeenCalledWith({
      data: { electionId: "e1", personId: "p1", personName: "مهناز کریمی", addedBy: "admin-1" },
    });
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data).toMatchObject({
      electionId: "e1",
      event: "INSPECTOR_ADDED",
      actorId: "admin-1",
      meta: { personId: "p1", personName: "مهناز کریمی" },
    });
  });

  it("refuses a candidate of this election", async () => {
    mockDb.electionCandidate.findFirst.mockResolvedValue({ personId: "p1", ownerId: "p1" });
    await expect(addInspector({ electionId: "e1", personId: "p1" }, actor)).rejects.toThrow(
      errorMSG.inspectorIsCandidate
    );
    expect(mockDb.electionCandidate.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { race: { electionId: "e1" }, OR: [{ personId: "p1" }, { ownerId: "p1" }] },
      })
    );
    expect(mockDb.electionInspector.create).not.toHaveBeenCalled();
  });

  it("refuses a representative standing for an owner", async () => {
    mockDb.electionCandidate.findFirst.mockResolvedValue({ personId: "p1", ownerId: "o9" });
    await expect(addInspector({ electionId: "e1", personId: "p1" }, actor)).rejects.toThrow(
      errorMSG.inspectorIsCandidate
    );
  });

  it("refuses an owner who put a representative forward", async () => {
    mockDb.electionCandidate.findFirst.mockResolvedValue({ personId: "rep", ownerId: "p1" });
    await expect(addInspector({ electionId: "e1", personId: "p1" }, actor)).rejects.toThrow(
      errorMSG.inspectorIsNominator
    );
  });

  it("refuses a person still on the default password", async () => {
    mockDb.person.findUnique.mockResolvedValue({ ...person, password: `hash:${person.phoneOne}` });
    await expect(addInspector({ electionId: "e1", personId: "p1" }, actor)).rejects.toThrow(
      errorMSG.inspectorDefaultPassword
    );
    expect(mockDb.electionInspector.create).not.toHaveBeenCalled();
  });

  it("refuses someone already inspecting it", async () => {
    mockDb.electionInspector.findUnique.mockResolvedValue({ id: "i1" });
    await expect(addInspector({ electionId: "e1", personId: "p1" }, actor)).rejects.toThrow(
      errorMSG.inspectorAlready
    );
  });

  it.each(["OPEN", "CLOSED", "PUBLISHED", "CANCELLED"])("is refused once %s", async (status) => {
    mockDb.election.findUnique.mockResolvedValue({ id: "e1", status });
    await expect(addInspector({ electionId: "e1", personId: "p1" }, actor)).rejects.toThrow(
      errorMSG.electionNotDraft
    );
    expect(mockDb.person.findUnique).not.toHaveBeenCalled();
  });
});

describe("removing an inspector", () => {
  const row = { id: "i1", electionId: "e1", personId: "p1", personName: "مهناز کریمی" };

  it("removes in a draft and logs INSPECTOR_REMOVED", async () => {
    mockDb.electionInspector.findUnique.mockResolvedValue(row);
    await removeInspector({ inspectorId: "i1" }, actor);
    expect(mockDb.electionInspector.delete).toHaveBeenCalledWith({ where: { id: "i1" } });
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data.event).toBe("INSPECTOR_REMOVED");
  });

  it("is refused after opening: votes are sealed to the inspectors of that moment", async () => {
    mockDb.electionInspector.findUnique.mockResolvedValue(row);
    mockDb.election.findUnique.mockResolvedValue({ id: "e1", status: "OPEN" });
    await expect(removeInspector({ inspectorId: "i1" }, actor)).rejects.toThrow(
      errorMSG.electionNotDraft
    );
    expect(mockDb.electionInspector.delete).not.toHaveBeenCalled();
  });
});
