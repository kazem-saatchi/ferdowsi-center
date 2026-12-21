import { db } from "@/lib/db";
import {
  addRace,
  cancelElection,
  deleteRace,
  reorderRaces,
  updateElectionSettings,
  updateRace,
} from "@/server/elections/elections";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));

const mockDb = db as unknown as DbMock;
const actor = { id: "admin-1", firstName: "سمیرا", lastName: "احمدی" };

const opensAt = new Date("2027-01-05T04:30:00Z");
const closesAt = new Date("2027-01-12T16:30:00Z");
/** While voting is on, and after the closing time has passed. */
const during = new Date("2027-01-08T09:00:00Z");
const afterClose = new Date("2027-01-12T17:00:00Z");
const stored = {
  id: "e1",
  title: "انتخابات هیئت مدیره",
  description: "توضیح",
  status: "DRAFT",
  weighting: "PER_UNIT",
  opensAt,
  closesAt,
  quorumPercent: 50,
  messageTemplate: "{name} {link}",
};
const settings = (over: Record<string, unknown> = {}) => ({
  id: "e1",
  title: stored.title,
  description: stored.description,
  opensAt,
  closesAt,
  quorumPercent: 50,
  messageTemplate: stored.messageTemplate,
  weighting: "PER_UNIT" as const,
  ...over,
});

function electionIs(status: string, over: Record<string, unknown> = {}) {
  mockDb.election.findUnique.mockResolvedValue({ ...stored, status, ...over });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.electionAccessLog.create.mockResolvedValue({});
  mockDb.election.update.mockResolvedValue({});
  mockDb.election.updateMany.mockResolvedValue({ count: 1 });
});

describe("election settings", () => {
  it("a draft takes every field", async () => {
    electionIs("DRAFT");
    await updateElectionSettings(settings({ title: "عنوان تازه", weighting: "BY_AREA" }), actor);
    expect(mockDb.election.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ title: "عنوان تازه", weighting: "BY_AREA" }),
      })
    );
  });

  it.each([
    ["a new title", { title: "عنوان دیگر" }, errorMSG.electionLockedFields],
    ["a new open time", { opensAt: new Date("2027-01-06T04:30:00Z") }, errorMSG.electionLockedFields],
    ["a new quorum", { quorumPercent: 60 }, errorMSG.electionLockedFields],
    ["a new message template", { messageTemplate: "متن دیگر" }, errorMSG.electionLockedFields],
    ["a new vote weight", { weighting: "BY_AREA" }, errorMSG.electionWeightingLocked],
    ["an earlier close", { closesAt: new Date("2027-01-10T16:30:00Z") }, errorMSG.electionCloseOnlyExtend],
  ])("an open election refuses %s", async (_what, change, message) => {
    electionIs("OPEN");
    await expect(updateElectionSettings(settings(change), actor, during)).rejects.toThrow(message);
    expect(mockDb.election.update).not.toHaveBeenCalled();
    expect(mockDb.election.updateMany).not.toHaveBeenCalled();
  });

  it("an open election takes a new description and a later close time, and logs both", async () => {
    electionIs("OPEN");
    const later = new Date("2027-01-13T16:30:00Z");
    await updateElectionSettings(settings({ description: "تازه", closesAt: later }), actor, during);
    expect(mockDb.election.updateMany).toHaveBeenCalledWith({
      where: { id: "e1", status: "OPEN", closesAt: { gt: during } },
      data: { description: "تازه", closesAt: later },
    });
    const events = mockDb.electionAccessLog.create.mock.calls.map((c) => c[0].data.event);
    expect(events).toEqual(["CLOSE_EXTENDED", "DESCRIPTION_CHANGED"]);
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data.meta).toMatchObject({
      from: closesAt.toISOString(),
      to: later.toISOString(),
      actorName: "سمیرا احمدی",
    });
  });

  it("refuses an extension once the closing time has passed, writing nothing", async () => {
    electionIs("OPEN");
    const later = new Date("2027-01-13T16:30:00Z");
    for (const at of [afterClose, closesAt]) {
      await expect(
        updateElectionSettings(settings({ closesAt: later }), actor, at)
      ).rejects.toThrow(errorMSG.electionCloseTimePassed);
    }
    expect(mockDb.election.updateMany).not.toHaveBeenCalled();
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it("refuses an extension when voting ran out between the read and the write", async () => {
    electionIs("OPEN");
    mockDb.election.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      updateElectionSettings(settings({ closesAt: new Date("2027-01-13T16:30:00Z") }), actor, during)
    ).rejects.toThrow(errorMSG.electionCloseTimePassed);
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it("still takes a new description after the closing time, without touching it", async () => {
    electionIs("OPEN");
    await updateElectionSettings(settings({ description: "تازه" }), actor, afterClose);
    expect(mockDb.election.updateMany).toHaveBeenCalledWith({
      where: { id: "e1", status: "OPEN" },
      data: { description: "تازه" },
    });
    const events = mockDb.electionAccessLog.create.mock.calls.map((c) => c[0].data.event);
    expect(events).toEqual(["DESCRIPTION_CHANGED"]);
  });

  it("refuses a change written after the election was closed meanwhile", async () => {
    electionIs("OPEN");
    mockDb.election.updateMany.mockResolvedValue({ count: 0 });
    mockDb.election.findUnique.mockResolvedValueOnce({ ...stored, status: "OPEN" });
    mockDb.election.findUnique.mockResolvedValueOnce({ status: "CLOSED" });
    await expect(
      updateElectionSettings(settings({ description: "تازه" }), actor, during)
    ).rejects.toThrow(errorMSG.electionNotEditable);
  });

  it.each(["CLOSED", "PUBLISHED", "CANCELLED"])("a %s election takes nothing", async (status) => {
    electionIs(status);
    await expect(
      updateElectionSettings(settings({ description: "x" }), actor)
    ).rejects.toThrow(errorMSG.electionNotEditable);
  });

  it("refuses a close time before the open time", async () => {
    electionIs("DRAFT");
    await expect(
      updateElectionSettings(settings({ closesAt: new Date("2027-01-01T00:00:00Z") }), actor)
    ).rejects.toThrow(errorMSG.electionCloseBeforeOpen);
  });
});

describe("cancelling", () => {
  it("needs a reason", async () => {
    electionIs("DRAFT");
    await expect(cancelElection({ id: "e1", reason: "  " }, actor)).rejects.toThrow(
      errorMSG.cancelReasonRequired
    );
    expect(mockDb.election.updateMany).not.toHaveBeenCalled();
  });

  it.each(["DRAFT", "OPEN", "CLOSED"])("works from %s and logs the reason", async (status) => {
    electionIs(status);
    mockDb.election.updateMany.mockResolvedValue({ count: 1 });
    await cancelElection({ id: "e1", reason: "تغییر تاریخ مجمع" }, actor);
    expect(mockDb.election.updateMany).toHaveBeenCalledWith({
      where: { id: "e1", status: { in: ["DRAFT", "OPEN", "CLOSED"] } },
      data: { status: "CANCELLED" },
    });
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data).toMatchObject({
      event: "ELECTION_CANCELLED",
      actorId: "admin-1",
      meta: { reason: "تغییر تاریخ مجمع", from: status },
    });
  });

  it.each(["PUBLISHED", "CANCELLED"])("is refused once %s", async (status) => {
    electionIs(status);
    await expect(cancelElection({ id: "e1", reason: "دلیل کافی" }, actor)).rejects.toThrow(
      errorMSG.electionCannotCancel
    );
  });

  it("loses to a status change made meanwhile", async () => {
    electionIs("CLOSED");
    mockDb.election.updateMany.mockResolvedValue({ count: 0 });
    await expect(cancelElection({ id: "e1", reason: "دلیل کافی" }, actor)).rejects.toThrow(
      errorMSG.electionCannotCancel
    );
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });
});

describe("races", () => {
  const race = { electionId: "e1", title: "هیئت مدیره", seats: 5, alternates: 2, maxChoices: 5 };

  beforeEach(() => {
    mockDb.electionRace.aggregate.mockResolvedValue({ _max: { sortOrder: 2 } });
  });

  it("adds a race at the end of the ballot", async () => {
    electionIs("DRAFT");
    await addRace(race, actor);
    expect(mockDb.electionRace.create).toHaveBeenCalledWith({
      data: { ...race, sortOrder: 3 },
    });
  });

  it.each([
    ["no seats", { seats: 0 }, errorMSG.raceSeatsMin],
    ["no choices", { maxChoices: 0 }, errorMSG.raceMaxChoicesMin],
    ["negative alternates", { alternates: -1 }, errorMSG.raceAlternatesMin],
    ["no title", { title: " " }, errorMSG.raceTitleRequired],
  ])("refuses a race with %s", async (_what, change, message) => {
    electionIs("DRAFT");
    await expect(addRace({ ...race, ...change }, actor)).rejects.toThrow(message);
    expect(mockDb.electionRace.create).not.toHaveBeenCalled();
  });

  it("refuses to add, edit, delete or reorder races of an open election", async () => {
    electionIs("OPEN");
    mockDb.electionRace.findUnique.mockResolvedValue({
      id: "r1",
      electionId: "e1",
      title: "هیئت مدیره",
      election: { ...stored, status: "OPEN" },
    });
    await expect(addRace(race, actor)).rejects.toThrow(errorMSG.electionNotDraft);
    await expect(updateRace({ ...race, id: "r1" }, actor)).rejects.toThrow(errorMSG.electionNotDraft);
    await expect(deleteRace("r1", actor)).rejects.toThrow(errorMSG.electionNotDraft);
    await expect(reorderRaces({ parentId: "e1", ids: ["r1"] })).rejects.toThrow(
      errorMSG.electionNotDraft
    );
    expect(mockDb.electionRace.create).not.toHaveBeenCalled();
    expect(mockDb.electionRace.update).not.toHaveBeenCalled();
    expect(mockDb.electionRace.delete).not.toHaveBeenCalled();
  });

  it("deletes a draft race with its candidates", async () => {
    mockDb.electionRace.findUnique.mockResolvedValue({
      id: "r1",
      electionId: "e1",
      title: "بازرس",
      election: stored,
    });
    await deleteRace("r1", actor);
    expect(mockDb.electionCandidate.deleteMany).toHaveBeenCalledWith({ where: { raceId: "r1" } });
    expect(mockDb.electionRace.delete).toHaveBeenCalledWith({ where: { id: "r1" } });
  });

  it("reorders only with every race named once", async () => {
    electionIs("DRAFT");
    mockDb.electionRace.findMany.mockResolvedValue([{ id: "r1" }, { id: "r2" }]);
    await expect(reorderRaces({ parentId: "e1", ids: ["r1"] })).rejects.toThrow(
      errorMSG.reorderMismatch
    );
    await expect(reorderRaces({ parentId: "e1", ids: ["r1", "r1"] })).rejects.toThrow(
      errorMSG.reorderMismatch
    );
    await reorderRaces({ parentId: "e1", ids: ["r2", "r1"] });
    expect(mockDb.electionRace.update.mock.calls.map((c) => c[0])).toEqual([
      { where: { id: "r2" }, data: { sortOrder: 1 } },
      { where: { id: "r1" }, data: { sortOrder: 2 } },
    ]);
  });
});
