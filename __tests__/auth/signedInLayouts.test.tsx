import AdminLayout from "@/app/(routes)/admin/layout";
import UserServerLayout from "@/app/(routes)/user/layout";
import ErrorComponentSimple from "@/components/ErrorComponentSimple";
import { verifyToken } from "@/utils/auth";
import { errorMSG } from "@/utils/messages";
import { redirect } from "next/navigation";

jest.mock("@/utils/auth", () => ({ verifyToken: jest.fn() }));
jest.mock("next/navigation", () => ({
  redirect: jest.fn(() => { throw new Error("NEXT_REDIRECT"); }),
}));
// The admin chrome is not under test, and pulls in client-only modules.
jest.mock("@/components/admin-side-panel/AdminSidebar", () => () => null);
jest.mock("@/components/layout/AppHeader", () => () => null);
jest.mock("@/components/ui/sidebar", () => ({ SidebarProvider: () => null }));
jest.mock("@/components/auth/WriteAccess", () => ({
  WriteAccessProvider: () => null,
  AdminWriteGate: () => null,
}));

const mockVerify = verifyToken as jest.Mock;

beforeEach(() => jest.clearAllMocks());

describe.each([
  ["admin", AdminLayout],
  ["user", UserServerLayout],
])("the %s layout", (_name, Layout) => {
  it("shows a try-again error, not the login page, when the check could not run", async () => {
    mockVerify.mockResolvedValue({ success: false, message: errorMSG.authUnavailable, unavailable: true });

    const page = await Layout({ children: null });

    expect(redirect).not.toHaveBeenCalled();
    expect(page).toMatchObject({ type: ErrorComponentSimple, props: { message: errorMSG.authUnavailable } });
  });

  it("still sends a signed-out visitor to the login page", async () => {
    mockVerify.mockResolvedValue({ success: false, message: errorMSG.unauthorized });

    await expect(Layout({ children: null })).rejects.toThrow("NEXT_REDIRECT");
    expect(redirect).toHaveBeenCalledWith("/");
  });
});
