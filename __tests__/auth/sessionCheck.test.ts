import { verifyToken } from "@/utils/auth";
import { db } from "@/lib/db";
import { errorMSG } from "@/utils/messages";

jest.mock("@/lib/db", () => ({
  db: { session: { findUnique: jest.fn() }, person: { findUnique: jest.fn() } },
}));
let token: string | undefined = "sess-1";
jest.mock("next/headers", () => ({
  cookies: () => ({ get: () => (token === undefined ? undefined : { value: token }) }),
}));

const mock = db as unknown as {
  session: { findUnique: jest.Mock };
  person: { findUnique: jest.Mock };
};

beforeEach(() => {
  jest.clearAllMocks();
  token = "sess-1";
  mock.session.findUnique.mockResolvedValue({ id: "sess-1", personId: "u1", expireAt: new Date(Date.now() + 60_000) });
  mock.person.findUnique.mockResolvedValue({ id: "u1", isActive: true });
});

describe("verifyToken, the session check behind every action", () => {
  it("looks up the cookie's session, then the person without the password", async () => {
    expect(await verifyToken()).toMatchObject({ success: true, person: { id: "u1" } });
    expect(mock.session.findUnique).toHaveBeenCalledWith({ where: { id: "sess-1" } });
    expect(mock.person.findUnique).toHaveBeenCalledWith({ where: { id: "u1" }, omit: { password: true } });
  });

  it("refuses without a cookie, asking the database nothing", async () => {
    token = undefined;
    expect(await verifyToken()).toEqual({ success: false, message: errorMSG.unauthorized });
    expect(mock.session.findUnique).not.toHaveBeenCalled();
  });

  it("refuses a token with no session", async () => {
    mock.session.findUnique.mockResolvedValue(null);
    expect(await verifyToken()).toEqual({ success: false, message: errorMSG.unauthorized });
    expect(mock.person.findUnique).not.toHaveBeenCalled();
  });

  it("refuses a session whose person is gone", async () => {
    mock.person.findUnique.mockResolvedValue(null);
    expect(await verifyToken()).toEqual({ success: false, message: errorMSG.userNotFound });
  });

  it("reports a database failure as the check being unavailable, not as signed out", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    mock.session.findUnique.mockRejectedValue(new Error("Can't reach database server"));
    expect(await verifyToken()).toEqual({
      success: false,
      message: errorMSG.authUnavailable,
      unavailable: true,
    });
  });
});
