import { randomBytes } from "crypto";
import { inspectorAction, voterAction } from "@/utils/handleServerAction";
import { signVoterCookie } from "@/server/elections/voterCookie";
import { verifyToken } from "@/utils/auth";
import { db } from "@/lib/db";
import { errorMSG } from "@/utils/messages";

jest.mock("@/utils/auth", () => ({ verifyToken: jest.fn() }));
jest.mock("@/lib/db", () => ({
  db: {
    electionInspector: { findUnique: jest.fn() },
    electionVoter: { findUnique: jest.fn() },
  },
}));

let cookieValue: string | undefined;
jest.mock("next/headers", () => ({
  cookies: () => ({
    get: (name: string) =>
      name === "election_voter" && cookieValue !== undefined
        ? { value: cookieValue }
        : undefined,
  }),
}));

const mockVerify = verifyToken as jest.MockedFunction<typeof verifyToken>;
const mockDb = db as unknown as {
  electionInspector: { findUnique: jest.Mock };
  electionVoter: { findUnique: jest.Mock };
};

const hour = 60 * 60 * 1000;
const openElection = {
  id: "e1",
  status: "OPEN",
  opensAt: new Date(Date.now() - hour),
  closesAt: new Date(Date.now() + hour),
};
const voterRow = { id: "v1", electionId: "e1", tokenVersion: 1, election: openElection };

beforeEach(() => {
  process.env.ELECTION_TOKEN_KEY = randomBytes(32).toString("base64");
  cookieValue = undefined;
  jest.clearAllMocks();
});

afterAll(() => {
  delete process.env.ELECTION_TOKEN_KEY;
});

describe("inspectorAction", () => {
  function signInAs(role: "ADMIN" | "USER") {
    mockVerify.mockResolvedValue({
      success: true,
      message: "ok",
      person: { id: `p-${role}`, role } as never,
    });
  }

  it("refuses a signed-in person who is not an inspector of the election, even an admin", async () => {
    signInAs("ADMIN");
    mockDb.electionInspector.findUnique.mockResolvedValue(null);
    const action = jest.fn();
    const result = await inspectorAction("e1", action);
    expect(result).toEqual({ success: false, message: errorMSG.notElectionInspector });
    expect(action).not.toHaveBeenCalled();
    expect(mockDb.electionInspector.findUnique).toHaveBeenCalledWith({
      where: { electionId_personId: { electionId: "e1", personId: "p-ADMIN" } },
    });
  });

  it("runs for an inspector of the election whatever their role", async () => {
    signInAs("USER");
    const inspector = { id: "i1", electionId: "e1", personId: "p-USER" };
    mockDb.electionInspector.findUnique.mockResolvedValue(inspector);
    const result = await inspectorAction("e1", async (user, row) => [user.id, row.id]);
    expect(result).toMatchObject({ success: true, data: ["p-USER", "i1"] });
  });

  it("refuses a visitor who is not signed in, before any lookup", async () => {
    mockVerify.mockResolvedValue({ success: false, message: errorMSG.unauthorized });
    const result = await inspectorAction("e1", jest.fn());
    expect(result).toEqual({ success: false, message: errorMSG.unauthorized });
    expect(mockDb.electionInspector.findUnique).not.toHaveBeenCalled();
  });

  it("refuses an election id that is not a string", async () => {
    signInAs("USER");
    const result = await inspectorAction({ in: ["e1"] } as never, jest.fn());
    expect(result).toEqual({ success: false, message: errorMSG.notElectionInspector });
    expect(mockDb.electionInspector.findUnique).not.toHaveBeenCalled();
  });
});

describe("voterAction", () => {
  it("runs with the voter from a valid cookie, without a login", async () => {
    cookieValue = signVoterCookie({ voterId: "v1", tokenVersion: 1 });
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow);
    const result = await voterAction(async (voter) => voter.id);
    expect(result).toMatchObject({ success: true, data: "v1" });
    expect(mockVerify).not.toHaveBeenCalled();
    expect(mockDb.electionVoter.findUnique).toHaveBeenCalledWith({
      where: { id: "v1" },
      include: { election: true },
    });
  });

  it("refuses without a cookie", async () => {
    const action = jest.fn();
    const result = await voterAction(action);
    expect(result).toEqual({ success: false, message: errorMSG.votingSessionExpired });
    expect(action).not.toHaveBeenCalled();
  });

  it("refuses a forged cookie without looking the voter up", async () => {
    const [, version, expires, session, sig] = signVoterCookie({ voterId: "v1", tokenVersion: 1 }).split(".");
    cookieValue = ["v2", version, expires, session, sig].join(".");
    const action = jest.fn();
    const result = await voterAction(action);
    expect(result).toEqual({ success: false, message: errorMSG.votingSessionExpired });
    expect(mockDb.electionVoter.findUnique).not.toHaveBeenCalled();
    expect(action).not.toHaveBeenCalled();
  });

  it("refuses a cookie from a link that has since been reissued", async () => {
    cookieValue = signVoterCookie({ voterId: "v1", tokenVersion: 1 });
    mockDb.electionVoter.findUnique.mockResolvedValue({ ...voterRow, tokenVersion: 2 });
    const action = jest.fn();
    const result = await voterAction(action);
    expect(result).toEqual({ success: false, message: errorMSG.votingLinkInvalid });
    expect(action).not.toHaveBeenCalled();
  });

  it("refuses a voter who no longer exists", async () => {
    cookieValue = signVoterCookie({ voterId: "v1", tokenVersion: 1 });
    mockDb.electionVoter.findUnique.mockResolvedValue(null);
    const result = await voterAction(jest.fn());
    expect(result).toEqual({ success: false, message: errorMSG.votingLinkInvalid });
  });

  it.each([
    ["closed", { status: "CLOSED" }],
    ["past closesAt while still OPEN", { closesAt: new Date(Date.now() - 1000) }],
    ["not yet open", { opensAt: new Date(Date.now() + hour) }],
    ["a draft", { status: "DRAFT" }],
  ])("refuses when the election is %s", async (_label, change) => {
    cookieValue = signVoterCookie({ voterId: "v1", tokenVersion: 1 });
    mockDb.electionVoter.findUnique.mockResolvedValue({
      ...voterRow,
      election: { ...openElection, ...change },
    });
    const action = jest.fn();
    const result = await voterAction(action);
    expect(result).toEqual({ success: false, message: errorMSG.electionNotAcceptingVotes });
    expect(action).not.toHaveBeenCalled();
  });

  it("passes on an error the action throws, like the other wrappers", async () => {
    cookieValue = signVoterCookie({ voterId: "v1", tokenVersion: 1 });
    mockDb.electionVoter.findUnique.mockResolvedValue(voterRow);
    const result = await voterAction(async () => {
      throw new Error("already voted");
    });
    expect(result).toEqual({ success: false, message: "already voted" });
  });
});
