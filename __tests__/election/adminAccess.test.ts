import { db } from "@/lib/db";
import {
  electionAdminReadAction,
  electionListReadAction,
} from "@/utils/handleServerAction";
import ElectionAdminLayout from "@/app/(routes)/admin/(election)/layout";
import ElectionLayout from "@/app/(routes)/admin/(election)/elections/[id]/layout";
import EmptyState from "@/components/EmptyState";
import getElectionResults from "@/app/api/actions/election/getElectionResults";
import getElectionLog from "@/app/api/actions/election/getElectionLog";
import getElections from "@/app/api/actions/election/getElections";
import publishResults from "@/app/api/actions/election/publishResults";
import { getElectionResults as readResults } from "@/server/elections/results";
import { listElectionLog } from "@/server/elections/queries";
import { publishResults as publish } from "@/server/elections/elections";
import { verifyToken } from "@/utils/auth";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

// MANAGER is the sitting board, often standing again: it sees nothing of an
// election before the results are published, and reads its admin pages
// once they are (docs/election/README.md, "Election admin pages"). Writes
// stay ADMIN only.

jest.mock("@/utils/auth", () => ({ verifyToken: jest.fn() }));
jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));
jest.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined }) }));
jest.mock("@/server/elections/results", () => ({
  ...jest.requireActual("@/server/elections/results"),
  getElectionResults: jest.fn(async () => "the results"),
}));
jest.mock("@/server/elections/queries", () => ({
  ...jest.requireActual("@/server/elections/queries"),
  listElectionLog: jest.fn(async () => "the log"),
}));
jest.mock("@/server/elections/elections", () => ({
  ...jest.requireActual("@/server/elections/elections"),
  publishResults: jest.fn(async () => ({ message: "published" })),
}));

const mockDb = db as unknown as DbMock;
const mockVerify = verifyToken as jest.Mock;

type Role = "ADMIN" | "MANAGER" | "STAFF" | "USER";

function signInAs(role: Role) {
  mockVerify.mockResolvedValue({
    success: true,
    message: "ok",
    person: { id: `p-${role}`, role, firstName: "x", lastName: "y" },
  });
}

function electionIs(status: string | null) {
  mockDb.election.findUnique.mockResolvedValue(status ? { status } : null);
}

const refused = { success: false, message: errorMSG.noPermission };
const BEFORE_PUBLISH = ["DRAFT", "OPEN", "CLOSED", "CANCELLED"];

beforeEach(() => jest.clearAllMocks());

describe("electionAdminReadAction", () => {
  it.each(["MANAGER", "STAFF", "USER"] as const)(
    "refuses %s a read that names no election, without running it",
    async (role) => {
      signInAs(role);
      const read = jest.fn();
      expect(await electionAdminReadAction(read)).toEqual(refused);
      expect(read).not.toHaveBeenCalled();
    }
  );

  it.each(BEFORE_PUBLISH)("refuses MANAGER an election that is %s", async (status) => {
    signInAs("MANAGER");
    electionIs(status);
    const read = jest.fn();
    expect(await electionAdminReadAction(read, "e1")).toEqual(refused);
    expect(read).not.toHaveBeenCalled();
    expect(mockDb.election.findUnique).toHaveBeenCalledWith({
      where: { id: "e1" },
      select: { status: true },
    });
  });

  it("refuses MANAGER an election that does not exist", async () => {
    signInAs("MANAGER");
    electionIs(null);
    const read = jest.fn();
    expect(await electionAdminReadAction(read, "e1")).toEqual(refused);
    expect(read).not.toHaveBeenCalled();
  });

  it("lets MANAGER read a published election", async () => {
    signInAs("MANAGER");
    electionIs("PUBLISHED");
    const result = await electionAdminReadAction(async (user) => user.id, "e1");
    expect(result).toMatchObject({ success: true, data: "p-MANAGER" });
  });

  it.each(["STAFF", "USER"] as const)("refuses %s even a published election", async (role) => {
    signInAs(role);
    electionIs("PUBLISHED");
    const read = jest.fn();
    expect(await electionAdminReadAction(read, "e1")).toEqual(refused);
    expect(read).not.toHaveBeenCalled();
  });

  it("runs for ADMIN whatever the status, without looking the election up", async () => {
    signInAs("ADMIN");
    expect(await electionAdminReadAction(async (user) => user.id)).toMatchObject({
      success: true,
      data: "p-ADMIN",
    });
    expect(await electionAdminReadAction(async (user) => user.id, "e1")).toMatchObject({
      success: true,
    });
    expect(mockDb.election.findUnique).not.toHaveBeenCalled();
  });
});

describe("electionListReadAction", () => {
  it("hands ADMIN every election and MANAGER only the published ones", async () => {
    const list = jest.fn(async (_user: unknown, publishedOnly: boolean) => publishedOnly);
    signInAs("ADMIN");
    expect(await electionListReadAction(list)).toMatchObject({ success: true, data: false });
    signInAs("MANAGER");
    expect(await electionListReadAction(list)).toMatchObject({ success: true, data: true });
  });

  it.each(["STAFF", "USER"] as const)("refuses %s", async (role) => {
    signInAs(role);
    const list = jest.fn();
    expect(await electionListReadAction(list)).toEqual(refused);
    expect(list).not.toHaveBeenCalled();
  });
});

describe("the election actions", () => {
  it("getElections lists only published elections for MANAGER", async () => {
    mockDb.election.findMany.mockResolvedValue([]);
    signInAs("MANAGER");
    await getElections();
    expect(mockDb.election.findMany.mock.calls[0][0].where).toEqual({ status: "PUBLISHED" });

    signInAs("ADMIN");
    await getElections();
    expect(mockDb.election.findMany.mock.calls[1][0].where).toBeUndefined();
  });

  it("getElectionResults: MANAGER is refused before publishing and reads after", async () => {
    signInAs("MANAGER");
    electionIs("CLOSED");
    expect(await getElectionResults("e1")).toEqual(refused);
    expect(readResults).not.toHaveBeenCalled();

    electionIs("PUBLISHED");
    expect(await getElectionResults("e1")).toMatchObject({ success: true, data: "the results" });
    expect(readResults).toHaveBeenCalledWith("e1");
  });

  it("getElectionLog checks the election the log is read for", async () => {
    signInAs("MANAGER");
    electionIs("OPEN");
    expect(await getElectionLog({ electionId: "e1" } as never)).toEqual(refused);
    expect(listElectionLog).not.toHaveBeenCalled();

    electionIs("PUBLISHED");
    expect(await getElectionLog({ electionId: "e1" } as never)).toMatchObject({ success: true });
    expect(mockDb.election.findUnique).toHaveBeenLastCalledWith({
      where: { id: "e1" },
      select: { status: true },
    });
  });

  it("publishing stays ADMIN only, MANAGER is refused whatever the status", async () => {
    signInAs("MANAGER");
    electionIs("PUBLISHED");
    expect(await publishResults({ id: "e1" })).toEqual(refused);
    electionIs("CLOSED");
    expect(await publishResults({ id: "e1" })).toEqual(refused);
    expect(publish).not.toHaveBeenCalled();

    signInAs("ADMIN");
    expect(await publishResults({ id: "e1" })).toMatchObject({ success: true });
    expect(publish).toHaveBeenCalledTimes(1);
  });
});

describe("the election pages' layouts", () => {
  it("the section layout lets ADMIN and MANAGER through to the (filtered) list", async () => {
    for (const role of ["ADMIN", "MANAGER"] as const) {
      signInAs(role);
      const page = await ElectionAdminLayout({ children: "the page" });
      expect(page.props.children).toBe("the page");
    }
  });

  it("the section layout shows anyone else a notice", async () => {
    signInAs("USER");
    const page = await ElectionAdminLayout({ children: "the page" });
    expect(page).toMatchObject({ type: EmptyState });
  });

  it.each(BEFORE_PUBLISH)(
    "an election's layout shows MANAGER a notice while it is %s",
    async (status) => {
      signInAs("MANAGER");
      electionIs(status);
      const page = await ElectionLayout({ children: "the page", params: Promise.resolve({ id: "e1" }) });
      expect(page).toMatchObject({ type: EmptyState });
    }
  );

  it("an election's layout shows MANAGER the page once it is published", async () => {
    signInAs("MANAGER");
    electionIs("PUBLISHED");
    const page = await ElectionLayout({ children: "the page", params: Promise.resolve({ id: "e1" }) });
    expect(page.props.children).toBe("the page");
  });

  it("an election's layout shows ADMIN the page whatever the status", async () => {
    signInAs("ADMIN");
    electionIs("DRAFT");
    const page = await ElectionLayout({ children: "the page", params: Promise.resolve({ id: "e1" }) });
    expect(page.props.children).toBe("the page");
  });

  it("an election's layout shows a USER a notice even once published", async () => {
    signInAs("USER");
    electionIs("PUBLISHED");
    const page = await ElectionLayout({ children: "the page", params: Promise.resolve({ id: "e1" }) });
    expect(page).toMatchObject({ type: EmptyState });
  });
});
