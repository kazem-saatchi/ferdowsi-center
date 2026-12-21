import { db } from "@/lib/db";
import { publishResults } from "@/server/elections/elections";
import { getElectionResults } from "@/server/elections/results";
import { errorMSG, successMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

// ELEC-10: «انتشار نتایج», CLOSED → PUBLISHED once, logged.

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));
jest.mock("@/server/elections/results", () => ({
  ...jest.requireActual("@/server/elections/results"),
  getElectionResults: jest.fn(),
}));

const mockDb = db as unknown as DbMock;
const mockResults = getElectionResults as jest.Mock;
const actor = { id: "admin-1", firstName: "سمیرا", lastName: "احمدی" };
const now = new Date("2027-01-13T09:00:00Z");

function counted(failed = 0) {
  return {
    turnout: { votedVoters: 7 },
    ballots: { counted: 7, annulled: 1, allBlank: 0 },
    checks: [
      { kind: "BALLOTS_VOTERS", label: "", expected: 7, actual: 7, ok: true },
      ...Array.from({ length: failed }, (_, i) => ({
        kind: "CANDIDATE_CHOICES",
        label: `c${i}`,
        expected: 3,
        actual: 2,
        ok: false,
      })),
    ],
    races: [],
  };
}

function setUp(over: { status?: string; updated?: number; failed?: number } = {}) {
  mockDb.election.findUnique.mockResolvedValue({ id: "e1", status: over.status ?? "CLOSED" });
  mockDb.election.updateMany.mockResolvedValue({ count: over.updated ?? 1 });
  mockDb.electionAccessLog.create.mockResolvedValue({});
  mockResults.mockResolvedValue(counted(over.failed ?? 0));
}

const logged = () => mockDb.electionAccessLog.create.mock.calls.map((call) => call[0].data);

beforeEach(() => jest.clearAllMocks());

describe("publishResults", () => {
  it.each(["DRAFT", "OPEN", "PUBLISHED", "CANCELLED"])(
    "is refused from %s, without writing anything",
    async (status) => {
      setUp({ status });
      await expect(publishResults({ id: "e1" }, actor, now)).rejects.toThrow(
        errorMSG.electionNotClosed
      );
      expect(mockDb.election.updateMany).not.toHaveBeenCalled();
      expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
    }
  );

  it("is refused for an election that does not exist", async () => {
    setUp();
    mockDb.election.findUnique.mockResolvedValue(null);
    await expect(publishResults({ id: "e1" }, actor, now)).rejects.toThrow(
      errorMSG.electionNotFound
    );
    expect(mockDb.election.updateMany).not.toHaveBeenCalled();
  });

  it("flips CLOSED to PUBLISHED with a conditional update and sets publishedAt", async () => {
    setUp();
    expect(await publishResults({ id: "e1" }, actor, now)).toEqual({
      message: successMSG.resultsPublished,
    });
    expect(mockDb.election.updateMany).toHaveBeenCalledTimes(1);
    expect(mockDb.election.updateMany).toHaveBeenCalledWith({
      where: { id: "e1", status: "CLOSED" },
      data: { status: "PUBLISHED", publishedAt: now },
    });
  });

  it("is refused when the conditional update changes no row (published or cancelled meanwhile)", async () => {
    setUp({ updated: 0 });
    await expect(publishResults({ id: "e1" }, actor, now)).rejects.toThrow(
      errorMSG.electionPublishChanged
    );
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it("logs RESULTS_PUBLISHED with the actor and the cross-checks", async () => {
    setUp();
    await publishResults({ id: "e1" }, actor, now);
    expect(logged()).toEqual([
      expect.objectContaining({
        electionId: "e1",
        event: "RESULTS_PUBLISHED",
        actorId: "admin-1",
        meta: {
          actorName: "سمیرا احمدی",
          checksOk: true,
          failedChecks: 0,
          votedVoters: 7,
          ballots: 7,
        },
      }),
    ]);
  });

  it("publishes despite a failed cross-check, and the log says so", async () => {
    setUp({ failed: 2 });
    await publishResults({ id: "e1" }, actor, now);
    expect(mockDb.election.updateMany).toHaveBeenCalledTimes(1);
    expect(logged()[0].meta).toMatchObject({ checksOk: false, failedChecks: 2 });
  });

  it("writes the status and the log in one transaction", async () => {
    setUp();
    await publishResults({ id: "e1" }, actor, now);
    expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
  });

  it("rejects a malformed id before reading anything", async () => {
    setUp();
    await expect(publishResults({ id: "" }, actor, now)).rejects.toThrow();
    expect(mockDb.election.findUnique).not.toHaveBeenCalled();
  });
});
