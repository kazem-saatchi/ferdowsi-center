import addPerson from "@/app/api/actions/person/addPerson";
import addPersonsFromFile from "@/app/api/actions/person/addPersonsFromFile";
import deactivatePersonById from "@/app/api/actions/person/deactivatePerson";
import searchPersons from "@/app/api/actions/election/searchPersons";
import deletePersonById from "@/app/api/actions/person/deletePerson";
import findPersonAll from "@/app/api/actions/person/findPersonAll";
import findPersonById from "@/app/api/actions/person/findPersonById";
import findPersonByShop from "@/app/api/actions/person/findPersonByShop";
import updatePersonInfo from "@/app/api/actions/person/updatePerson";
import updatePersonRole from "@/app/api/actions/person/updatePersonRule";
import updateUserPassword from "@/app/api/actions/user/updatePersonPassword";
import findAllShopsByPerson from "@/app/api/actions/user/findAllShopsByPerson";
import findUserQuickState from "@/app/api/actions/user/getUserQuickState";
import { loginUser } from "@/app/api/actions/auth/loginUser";
import { logoutUser } from "@/app/api/actions/auth/logoutUser";
import { db } from "@/lib/db";
import { errorMSG } from "@/utils/messages";
import { labels } from "@/utils/label";

jest.mock("@/lib/db", () => {
  const model = () => ({
    findUnique: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), create: jest.fn(), update: jest.fn(),
    updateMany: jest.fn(), delete: jest.fn(), deleteMany: jest.fn(), count: jest.fn(), aggregate: jest.fn(),
  });
  const m = {
    person: model(), shop: model(), shopHistory: model(), charge: model(), payment: model(), session: model(),
    electionInspector: model(), electionCandidate: model(), electionVoter: model(),
    election: model(), electionAccessLog: model(),
    $transaction: jest.fn(),
  };
  return { db: m };
});

// The file import opens its own client; hand it the same mock.
jest.mock("@prisma/client", () => {
  const actual = jest.requireActual("@prisma/client");
  return { ...actual, PrismaClient: jest.fn(() => jest.requireMock("@/lib/db").db) };
});

jest.mock("@/utils/hashPassword", () => ({
  hashPassword: jest.fn(async (p: string) => `hash:${p}`),
  comparePassword: jest.fn(async (p: string, h: string) => h === `hash:${p}`),
}));

let actor: { id: string; role: string; firstName: string; lastName: string };
jest.mock("@/utils/handleServerAction", () => {
  const run = async (fn: (u: unknown) => Promise<unknown>) => {
    try {
      return { success: true, data: await fn(actor) };
    } catch (e) {
      return { success: false, message: (e as Error).message };
    }
  };
  return { handleServerAction: run, adminWriteAction: run, adminReadAction: run, electionAdminReadAction: run };
});

const cookieSet = jest.fn();
const cookieDelete = jest.fn();
let cookieToken: string | undefined;
jest.mock("next/headers", () => ({
  cookies: () => ({
    set: cookieSet,
    delete: cookieDelete,
    get: () => (cookieToken ? { value: cookieToken } : undefined),
  }),
}));
jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));

jest.mock("@/server/balances/shop", () => ({
  calculateShopBalance: jest.fn(async ({ plaque }) => ({ plaque, balance: plaque * 10 })),
  calculatePersonBalanceByShop: jest.fn(async ({ personName, plaque }) => ({ personName, plaque })),
}));

type M = Record<string, jest.Mock>;
const mock = db as unknown as Record<string, M> & { $transaction: jest.Mock };

const personRow = (id: string, extra = {}) => ({
  id, IdNumber: `n-${id}`, firstName: "نام", lastName: id, phoneOne: "0912", phoneTwo: null,
  isActive: true, role: "USER", address: null, visable: true, ...extra,
});

beforeEach(() => {
  jest.clearAllMocks();
  actor = { id: "admin", role: "ADMIN", firstName: "مدیر", lastName: "کل" };
  mock.$transaction.mockImplementation(async (arg: unknown) =>
    Array.isArray(arg) ? Promise.all(arg) : (arg as (tx: unknown) => unknown)(mock)
  );
  mock.person.create.mockImplementation(async ({ data }) => ({ id: "new", ...data }));
  mock.person.update.mockImplementation(async ({ where, data }) => ({ ...personRow(where.id), ...data }));
  mock.person.findUnique.mockResolvedValue(null);
  cookieToken = undefined;
});

describe("addPerson", () => {
  const data = { IdNumber: "0011", firstName: "علی", lastName: "رضایی", phoneOne: "0912", phoneTwo: null, password: "secret-1" };

  it("creates a person with a hashed password", async () => {
    const result = await addPerson(data);
    expect(result).toEqual({ success: true, data: { id: "new", message: expect.any(String) } });
    expect(mock.person.create.mock.calls[0][0]).toEqual({ data: { ...data, password: "hash:secret-1" } });
  });

  it("refuses a national ID already on file", async () => {
    mock.person.findUnique.mockResolvedValue(personRow("p1"));
    expect(await addPerson(data)).toEqual({ success: false, message: errorMSG.duplicateId });
    expect(mock.person.create).not.toHaveBeenCalled();
  });

  it("refuses a password under 8 characters", async () => {
    expect(await addPerson({ ...data, password: "1234567" })).toEqual({ success: false, message: errorMSG.passwordTooShort });
    expect(mock.person.create).not.toHaveBeenCalled();
  });
});

describe("addPersonsFromFile", () => {
  const row = (id: string) => ({ IdNumber: id, firstName: "ف", lastName: id, phoneOne: `0912000${id}`, phoneTwo: null, password: "" });

  it("adds new people with their first phone as password and skips known IDs", async () => {
    mock.person.findUnique.mockImplementation(async ({ where }) => (where.IdNumber === "222" ? { id: "x" } : null));

    const result = await addPersonsFromFile([row("111"), row("222")]);

    expect(result).toEqual({ success: true, data: { message: expect.any(String), count: 1, skippedIdNumbers: ["222"] } });
    expect(mock.person.create.mock.calls.map((c) => c[0].data)).toEqual([
      { IdNumber: "111", firstName: "ف", lastName: "111", phoneOne: "0912000111", phoneTwo: null, password: "hash:0912000111" },
    ]);
  });

  it("stops the whole file on an invalid row", async () => {
    const result = await addPersonsFromFile([row("111"), { ...row("2"), phoneOne: "12" }]);
    expect(result).toEqual({ success: false, message: expect.stringMatching(/^Validation error: /) });
    expect(mock.person.create).not.toHaveBeenCalled();
  });
});

describe("updatePersonInfo", () => {
  const data = { id: "p1", IdNumber: "0011", firstName: "علی", lastName: "رضایی", phoneOne: "0912", phoneTwo: null, isActive: true };

  it("updates the person alone when the name is unchanged", async () => {
    mock.person.findUnique.mockResolvedValue({ firstName: "علی", lastName: "رضایی" });

    const result = await updatePersonInfo(data);

    expect(result).toEqual({ success: true, data: { personId: "0011", lastName: "رضایی", message: expect.any(String), renamedRows: 0 } });
    expect(mock.person.update.mock.calls[0][0]).toEqual({
      where: { id: "p1" },
      data: { IdNumber: "0011", firstName: "علی", lastName: "رضایی", phoneOne: "0912", phoneTwo: null, isActive: true },
    });
    expect(mock.shop.updateMany).not.toHaveBeenCalled();
  });

  it("pushes a new name into every copy of it", async () => {
    mock.person.findUnique.mockResolvedValue({ firstName: "علی", lastName: "قدیم" });
    for (const [model, n] of [["shop", 1], ["shopHistory", 2], ["charge", 3], ["payment", 4]] as const) {
      mock[model].updateMany.mockResolvedValue({ count: n });
    }

    const result = await updatePersonInfo(data);

    expect(result.data?.renamedRows).toBe(1 + 1 + 2 + 3 + 4);
    expect(mock.shop.updateMany.mock.calls.map((c) => c[0])).toEqual([
      { where: { ownerId: "p1" }, data: { ownerName: "علی رضایی" } },
      { where: { renterId: "p1" }, data: { renterName: "علی رضایی" } },
    ]);
    for (const model of ["shopHistory", "charge", "payment"]) {
      expect(mock[model].updateMany.mock.calls[0][0]).toEqual({ where: { personId: "p1" }, data: { personName: "علی رضایی" } });
    }
  });

  it("refuses an unknown person", async () => {
    expect(await updatePersonInfo(data)).toEqual({ success: false, message: errorMSG.personNotFound });
  });

  it("refuses a national ID that belongs to someone else", async () => {
    mock.person.findUnique.mockResolvedValue({ firstName: "علی", lastName: "رضایی" });
    mock.person.findFirst.mockResolvedValue({ id: "p2" });

    expect(await updatePersonInfo(data)).toEqual({ success: false, message: errorMSG.duplicateId });
    expect(mock.person.findFirst).toHaveBeenCalledWith({ where: { IdNumber: "0011", id: { not: "p1" } }, select: { id: true } });
    expect(mock.person.update).not.toHaveBeenCalled();
  });
});

describe("keeping an active admin", () => {
  const admin = { id: "a1", role: "ADMIN", isActive: true, firstName: "علی", lastName: "رضایی" };
  const edit = { id: "a1", IdNumber: "0011", firstName: "علی", lastName: "رضایی", phoneOne: "0912", phoneTwo: null };

  it.each([
    ["demoting", () => updatePersonRole({ userId: "a1", role: "MANAGER" })],
    ["deactivating", () => updatePersonInfo({ ...edit, isActive: false })],
  ])("refuses %s the only active admin", async (_label, run) => {
    mock.person.findUnique.mockResolvedValue(admin);
    mock.person.count.mockResolvedValue(0);

    expect(await run()).toEqual({ success: false, message: errorMSG.lastAdmin });
    expect(mock.person.count).toHaveBeenCalledWith({ where: { role: "ADMIN", isActive: true, id: { not: "a1" } } });
    expect(mock.person.update).not.toHaveBeenCalled();
  });

  it("allows it while another active admin remains", async () => {
    mock.person.findUnique.mockResolvedValue(admin);
    mock.person.count.mockResolvedValue(1);
    expect((await updatePersonRole({ userId: "a1", role: "MANAGER" })).success).toBe(true);
  });

  it("refuses a role change for someone who does not exist", async () => {
    expect(await updatePersonRole({ userId: "nobody", role: "USER" })).toEqual({ success: false, message: errorMSG.personNotFound });
  });
});

describe("updatePersonRole / deletePersonById", () => {
  it("sets the role", async () => {
    mock.person.findUnique.mockResolvedValue(personRow("p1"));
    const result = await updatePersonRole({ userId: "p1", role: "MANAGER" });
    expect(result).toEqual({ success: true, data: { lastName: "p1", message: expect.any(String) } });
    expect(mock.person.update.mock.calls[0][0]).toEqual({ where: { id: "p1" }, data: { role: "MANAGER" } });
  });

  const noRecords = { ownedShops: 0, rentedShops: 0, histories: 0, charges: 0, payments: 0 };

  it("deletes a person with no records, and their sessions", async () => {
    mock.person.findUnique.mockResolvedValue({ ...personRow("p1"), _count: noRecords });
    expect((await deletePersonById("p1")).data?.deleted).toBe(true);
    expect(mock.person.delete.mock.calls[0][0]).toEqual({ where: { id: "p1" } });
    expect(mock.session.deleteMany).toHaveBeenCalledWith({ where: { personId: "p1" } });
  });

  it.each(Object.keys(noRecords))("refuses a person with %s", async (relation) => {
    mock.person.findUnique.mockResolvedValue({ ...personRow("p1"), _count: { ...noRecords, [relation]: 1 } });
    expect(await deletePersonById("p1")).toEqual({ success: true, data: { deleted: false, message: errorMSG.personHasRecords } });
    expect(mock.person.delete).not.toHaveBeenCalled();
  });

  it.each(["electionInspector", "electionCandidate", "electionVoter", "election", "electionAccessLog"])("refuses a person named in %s", async (table) => {
    mock.person.findUnique.mockResolvedValue({ ...personRow("p1"), _count: noRecords });
    mock[table].count.mockResolvedValueOnce(1);
    expect(await deletePersonById("p1")).toEqual({ success: true, data: { deleted: false, message: errorMSG.personInElection } });
    expect(mock.person.delete).not.toHaveBeenCalled();
  });

  it("refuses an admin deleting themself", async () => {
    mock.person.findUnique.mockResolvedValue({ ...personRow("admin"), role: "ADMIN", _count: noRecords });
    expect(await deletePersonById("admin")).toEqual({ success: false, message: errorMSG.cannotDeleteSelf });
    expect(mock.person.delete).not.toHaveBeenCalled();
  });

  it("refuses to delete an unknown person", async () => {
    expect(await deletePersonById("p1")).toEqual({ success: false, message: errorMSG.userNotFound });
  });
});

describe("deactivatePersonById", () => {
  it("keeps the person and marks them inactive", async () => {
    mock.person.findUnique.mockResolvedValue(personRow("p1"));
    expect((await deactivatePersonById("p1")).success).toBe(true);
    expect(mock.person.update.mock.calls[0][0]).toEqual({ where: { id: "p1" }, data: { isActive: false } });
    expect(mock.person.delete).not.toHaveBeenCalled();
  });

  it("refuses oneself, the last admin and an unknown person", async () => {
    expect(await deactivatePersonById("admin")).toEqual({ success: false, message: errorMSG.cannotDeactivateSelf });
    mock.person.findUnique.mockResolvedValue({ ...personRow("p1"), role: "ADMIN" });
    mock.person.count.mockResolvedValue(0);
    expect(await deactivatePersonById("p1")).toEqual({ success: false, message: errorMSG.lastAdmin });
    mock.person.findUnique.mockResolvedValue(null);
    expect(await deactivatePersonById("p2")).toEqual({ success: false, message: errorMSG.userNotFound });
    expect(mock.person.update).not.toHaveBeenCalled();
  });
});

describe("person reads", () => {
  it("searches active people only", async () => {
    mock.person.findMany.mockResolvedValue([personRow("p1")]);
    expect((await searchPersons({ query: "نام" })).success).toBe(true);
    expect(mock.person.findMany.mock.calls[0][0].where).toMatchObject({ visable: true, isActive: true });
  });

  it("lists visible people without their password", async () => {
    mock.person.findMany.mockResolvedValue([personRow("p1")]);
    expect((await findPersonAll()).data?.persons).toEqual([personRow("p1")]);
    expect(mock.person.findMany.mock.calls[0][0]).toEqual({ where: { visable: true }, omit: { password: true } });
  });

  it("finds a person by national ID", async () => {
    mock.person.findUnique.mockResolvedValue(personRow("p1"));
    expect((await findPersonById("n-p1")).data?.person).toEqual(personRow("p1"));
    expect(mock.person.findUnique.mock.calls[0][0]).toEqual({ where: { IdNumber: "n-p1" }, omit: { password: true } });
    mock.person.findUnique.mockResolvedValue(null);
    expect(await findPersonById("x")).toEqual({ success: false, message: errorMSG.personIdNotFound });
  });

  it("lists a unit's owner, renter and history people", async () => {
    mock.shop.findUnique.mockResolvedValue({
      owner: personRow("o1"), renter: personRow("r1"),
      histories: [{ person: personRow("o0") }],
    });
    const result = await findPersonByShop("s1");
    expect(result.data?.persons.map((p: { id: string }) => p.id)).toEqual(["o1", "r1", "o0"]);
  });
});

describe("updateUserPassword", () => {
  const change = { userId: "u1", password: "new-secret", currentPassword: "old-pass" };

  beforeEach(() => {
    mock.person.findUnique.mockResolvedValue({ ...personRow("u1"), password: "hash:old-pass" });
  });

  it("lets a user change their own password with the current one", async () => {
    actor = { id: "u1", role: "USER", firstName: "", lastName: "" };
    expect((await updateUserPassword(change)).success).toBe(true);
    expect(mock.person.update.mock.calls[0][0]).toEqual({ where: { id: "u1" }, data: { password: "hash:new-secret" } });
  });

  it("refuses a new password under 8 characters", async () => {
    expect(await updateUserPassword({ ...change, password: "short" })).toEqual({ success: false, message: errorMSG.passwordTooShort });
  });

  it("refuses a wrong current password", async () => {
    actor = { id: "u1", role: "USER", firstName: "", lastName: "" };
    expect(await updateUserPassword({ ...change, currentPassword: "nope" })).toEqual({ success: false, message: errorMSG.invalidPassword });
  });

  it("refuses another user's password", async () => {
    actor = { id: "u2", role: "MANAGER", firstName: "", lastName: "" };
    expect(await updateUserPassword(change)).toEqual({ success: false, message: errorMSG.noPermission });
    expect(mock.person.update).not.toHaveBeenCalled();
  });

  it("lets an admin set anyone's without the current one", async () => {
    expect((await updateUserPassword({ ...change, currentPassword: "x" })).success).toBe(true);
  });

  it("signs the user out elsewhere but keeps the session they are using", async () => {
    actor = { id: "u1", role: "USER", firstName: "", lastName: "" };
    cookieToken = "sess-here";

    await updateUserPassword(change);

    expect(mock.session.deleteMany).toHaveBeenCalledWith({ where: { personId: "u1", NOT: { id: "sess-here" } } });
  });

  it("signs the person out everywhere on an admin reset", async () => {
    cookieToken = "admin-sess";

    await updateUserPassword(change);

    expect(mock.session.deleteMany).toHaveBeenCalledWith({ where: { personId: "u1" } });
  });
});

describe("the signed-in user's own pages", () => {
  it("lists their units with balances", async () => {
    actor = { id: "u1", role: "USER", firstName: "علی", lastName: "رضایی" };
    mock.shop.findMany.mockImplementation(async ({ where }) =>
      where.ownerId ? [{ id: "s1", plaque: 1 }] : [{ id: "s2", plaque: 2 }]
    );

    const result = await findAllShopsByPerson();

    expect(result.data).toEqual({
      message: expect.any(String),
      shopsOwned: [{ id: "s1", plaque: 1 }],
      shopsRented: [{ id: "s2", plaque: 2 }],
      shopsBalance: [{ plaque: 1, balance: 10 }, { plaque: 2, balance: 20 }],
      shopsBalanceByPerson: [{ personName: "علی رضایی", plaque: 1 }, { personName: "علی رضایی", plaque: 2 }],
    });
  });

  it("sums their quick state, for themself or an admin only", async () => {
    mock.shop.count.mockResolvedValue(2);
    mock.charge.aggregate.mockResolvedValue({ _sum: { amount: 300 } });
    mock.payment.aggregate.mockResolvedValue({ _sum: { amount: null } });

    expect((await findUserQuickState("u1")).data).toEqual({ shopsCount: 2, totalBalance: -300 });
    actor = { id: "u2", role: "MANAGER", firstName: "", lastName: "" };
    expect(await findUserQuickState("u1")).toEqual({ success: false, message: errorMSG.unauthorized });
  });
});

describe("loginUser", () => {
  const user = { ...personRow("u1"), role: "MANAGER", password: "hash:right" };

  it("opens a 30-day session and sets the cookie", async () => {
    mock.person.findUnique.mockResolvedValue(user);
    mock.session.create.mockResolvedValue({ id: "sess-1" });
    const before = Date.now();

    const result = await loginUser({ IdNumber: "n-u1", password: "right" });

    expect(result).toEqual({ success: true, message: labels.loginSuccessful, role: "MANAGER" });
    const { data } = mock.session.create.mock.calls[0][0];
    expect(data).toEqual({ idNumber: "n-u1", personId: "u1", expireAt: expect.any(String) });
    expect(Date.parse(data.expireAt) - before).toBeGreaterThanOrEqual(30 * 86400_000);
    expect(cookieSet).toHaveBeenCalledWith("token", "sess-1", { httpOnly: true, maxAge: 30 * 86400 });
  });

  it.each([
    ["an unknown national ID", null, "right", labels.invalidPassword],
    ["a wrong password", user, "wrong", labels.invalidPassword],
  ])("refuses %s", async (_label, found, password, message) => {
    mock.person.findUnique.mockResolvedValue(found);
    expect(await loginUser({ IdNumber: "n-u1", password })).toEqual({ success: false, message });
    expect(mock.session.create).not.toHaveBeenCalled();
    expect(cookieSet).not.toHaveBeenCalled();
  });

  it("refuses an inactive person once the password matches", async () => {
    mock.person.findUnique.mockResolvedValue({ ...user, isActive: false });
    expect(await loginUser({ IdNumber: "n-u1", password: "right" })).toEqual({ success: false, message: errorMSG.accountInactive });
    expect(mock.session.create).not.toHaveBeenCalled();
    expect(cookieSet).not.toHaveBeenCalled();
  });

  it("checks a password even for an unknown national ID, so both take as long", async () => {
    const { comparePassword } = jest.requireMock("@/utils/hashPassword");
    await loginUser({ IdNumber: "unknown", password: "guess" });
    expect(comparePassword).toHaveBeenCalledWith("guess", expect.any(String));
  });

  it("hides a database error behind a generic message", async () => {
    mock.person.findUnique.mockRejectedValue(new Error("db down"));
    jest.spyOn(console, "error").mockImplementation(() => {});
    expect(await loginUser({ IdNumber: "n-u1", password: "x" })).toEqual({ success: false, message: labels.errorOnLogin });
  });
});

describe("logoutUser", () => {
  it("ends the session, not just the cookie", async () => {
    cookieToken = "sess-1";

    expect((await logoutUser()).success).toBe(true);

    expect(mock.session.deleteMany).toHaveBeenCalledWith({ where: { id: "sess-1" } });
    expect(cookieDelete).toHaveBeenCalledWith("token");
  });

  it("clears out expired sessions on login", async () => {
    mock.person.findUnique.mockResolvedValue({ ...personRow("u1"), password: "hash:right" });
    mock.session.create.mockResolvedValue({ id: "sess-2" });

    await loginUser({ IdNumber: "n-u1", password: "right" });

    expect(mock.session.deleteMany).toHaveBeenCalledWith({ where: { expireAt: { lt: expect.any(Date) } } });
  });
});
