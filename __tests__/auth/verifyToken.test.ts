import { verifyToken } from "@/utils/auth";
import { db } from "@/lib/db";
import { errorMSG } from "@/utils/messages";

jest.mock("@/lib/db", () => ({
  db: { session: { findUnique: jest.fn() }, person: { findUnique: jest.fn() } },
}));
jest.mock("next/headers", () => ({ cookies: () => ({ get: () => ({ value: "sess-1" }) }) }));

const mock = db as unknown as {
  session: { findUnique: jest.Mock };
  person: { findUnique: jest.Mock };
};

const person = { id: "u1", role: "USER", isActive: true };

beforeEach(() => {
  mock.session.findUnique.mockResolvedValue({ id: "sess-1", personId: "u1", expireAt: new Date(Date.now() + 60_000) });
});

describe("verifyToken", () => {
  it("accepts a live session of an active person", async () => {
    mock.person.findUnique.mockResolvedValue(person);
    expect(await verifyToken()).toEqual({ success: true, message: expect.any(String), person });
  });

  it("refuses an expired session", async () => {
    mock.session.findUnique.mockResolvedValue({ id: "sess-1", personId: "u1", expireAt: new Date(Date.now() - 1) });
    expect(await verifyToken()).toEqual({ success: false, message: errorMSG.sessionExpired });
  });

  it("refuses a person who was deactivated after signing in", async () => {
    mock.person.findUnique.mockResolvedValue({ ...person, isActive: false });
    expect(await verifyToken()).toEqual({ success: false, message: errorMSG.accountInactive });
  });
});
