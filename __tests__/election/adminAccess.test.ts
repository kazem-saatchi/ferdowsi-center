import { electionAdminReadAction } from "@/utils/handleServerAction";
import ElectionAdminLayout from "@/app/(routes)/admin/(election)/layout";
import EmptyState from "@/components/EmptyState";
import { verifyToken } from "@/utils/auth";
import { errorMSG } from "@/utils/messages";

// MANAGER is the sitting board, often standing again: it must see nothing of
// an election before the results are published (docs/election/README.md).

jest.mock("@/utils/auth", () => ({ verifyToken: jest.fn() }));
jest.mock("@/lib/db", () => ({ db: {} }));
jest.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined }) }));

const mockVerify = verifyToken as jest.Mock;

function signInAs(role: "ADMIN" | "MANAGER" | "STAFF" | "USER") {
  mockVerify.mockResolvedValue({
    success: true,
    message: "ok",
    person: { id: `p-${role}`, role },
  });
}

beforeEach(() => jest.clearAllMocks());

describe("electionAdminReadAction", () => {
  it.each(["MANAGER", "STAFF", "USER"] as const)("refuses %s without running the read", async (role) => {
    signInAs(role);
    const read = jest.fn();
    expect(await electionAdminReadAction(read)).toEqual({
      success: false,
      message: errorMSG.noPermission,
    });
    expect(read).not.toHaveBeenCalled();
  });

  it("runs for ADMIN", async () => {
    signInAs("ADMIN");
    const result = await electionAdminReadAction(async (user) => user.id);
    expect(result).toMatchObject({ success: true, data: "p-ADMIN" });
  });
});

describe("the election pages' layout", () => {
  it("shows MANAGER a notice instead of the page", async () => {
    signInAs("MANAGER");
    const page = await ElectionAdminLayout({ children: "the page" });
    expect(page).toMatchObject({ type: EmptyState });
  });

  it("shows ADMIN the page", async () => {
    signInAs("ADMIN");
    const page = await ElectionAdminLayout({ children: "the page" });
    expect(page.props.children).toBe("the page");
  });
});
