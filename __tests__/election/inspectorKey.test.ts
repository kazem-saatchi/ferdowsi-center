import { generateKeyPairSync } from "crypto";
import { db } from "@/lib/db";
import { canonicalPublicKey, setInspectorKey } from "@/server/elections/inspectors";
import { getInspectorElection, listMyInspections } from "@/server/elections/queries";
import { keyFileName, parseKeyFile } from "@/lib/election/keyFile";
import setInspectorKeyAction from "@/app/api/actions/election/setInspectorKey";
import { verifyToken } from "@/utils/auth";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));
jest.mock("@/utils/auth", () => ({ verifyToken: jest.fn() }));
jest.mock("next/headers", () => ({ cookies: () => ({ get: () => undefined }) }));

const mockDb = db as unknown as DbMock;
const inspectorPerson = { id: "p1", firstName: "مهناز", lastName: "کریمی" };
const inspector = {
  id: "i1",
  electionId: "e1",
  personId: "p1",
  personName: "مهناز کریمی",
  publicKey: null as string | null,
  keySetAt: null,
  addedBy: "admin-1",
};
const now = new Date("2027-01-03T14:52:00Z");

/** A real P-256 key pair as JWK, like the browser makes. */
function jwkPair() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return {
    pub: publicKey.export({ format: "jwk" }) as Record<string, string>,
    priv: privateKey.export({ format: "jwk" }) as Record<string, string>,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockDb.election.findUnique.mockResolvedValue({ id: "e1", status: "DRAFT" });
  mockDb.electionInspector.updateMany.mockResolvedValue({ count: 1 });
  mockDb.electionAccessLog.create.mockResolvedValue({});
});

describe("an inspector saving their public key", () => {
  it("stores only kty, crv, x and y, while DRAFT, and logs INSPECTOR_KEY_SET", async () => {
    const { pub } = jwkPair();
    const result = await setInspectorKey(
      { electionId: "e1", publicKeyJwk: JSON.stringify({ ...pub, key_ops: [], ext: true }) },
      inspector,
      inspectorPerson,
      now
    );
    expect(result.keySetAt).toBe(now);
    expect(mockDb.electionInspector.updateMany).toHaveBeenCalledWith({
      where: { id: "i1" },
      data: {
        publicKey: JSON.stringify({ kty: "EC", crv: "P-256", x: pub.x, y: pub.y }),
        keySetAt: now,
      },
    });
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data).toMatchObject({
      electionId: "e1",
      event: "INSPECTOR_KEY_SET",
      actorId: "p1",
      meta: { actorName: "مهناز کریمی", inspectorId: "i1", replaced: false },
    });
  });

  it("replaces an earlier key and says so in the log", async () => {
    const { pub } = jwkPair();
    await setInspectorKey(
      { electionId: "e1", publicKeyJwk: JSON.stringify(pub) },
      { ...inspector, publicKey: "{\"old\":true}" },
      inspectorPerson,
      now
    );
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data.meta.replaced).toBe(true);
  });

  it.each(["OPEN", "CLOSED", "PUBLISHED", "CANCELLED"])("is refused once the election is %s", async (status) => {
    mockDb.election.findUnique.mockResolvedValue({ id: "e1", status });
    const { pub } = jwkPair();
    await expect(
      setInspectorKey({ electionId: "e1", publicKeyJwk: JSON.stringify(pub) }, inspector, inspectorPerson)
    ).rejects.toThrow(errorMSG.inspectorKeyOnlyDraft);
    expect(mockDb.electionInspector.updateMany).not.toHaveBeenCalled();
  });

  it("is refused when the election opened between the read and the write", async () => {
    // The read said DRAFT; the locked row in the transaction says OPEN.
    mockDb.$queryRaw.mockResolvedValueOnce([{ id: "e1", status: "OPEN" }]);
    const { pub } = jwkPair();
    await expect(
      setInspectorKey({ electionId: "e1", publicKeyJwk: JSON.stringify(pub) }, inspector, inspectorPerson)
    ).rejects.toThrow(errorMSG.inspectorKeyOnlyDraft);
    expect(mockDb.electionInspector.updateMany).not.toHaveBeenCalled();
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it("is refused when the inspector was removed between the read and the write", async () => {
    mockDb.electionInspector.updateMany.mockResolvedValue({ count: 0 });
    const { pub } = jwkPair();
    await expect(
      setInspectorKey({ electionId: "e1", publicKeyJwk: JSON.stringify(pub) }, inspector, inspectorPerson)
    ).rejects.toThrow(errorMSG.notElectionInspector);
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it("refuses a JWK with the private part, and stores nothing", async () => {
    const { priv } = jwkPair();
    await expect(
      setInspectorKey({ electionId: "e1", publicKeyJwk: JSON.stringify(priv) }, inspector, inspectorPerson)
    ).rejects.toThrow(errorMSG.inspectorKeyHasPrivate);
    expect(mockDb.electionInspector.updateMany).not.toHaveBeenCalled();
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it.each([
    ["not JSON", "not json"],
    ["another curve", JSON.stringify({ kty: "EC", crv: "P-384", x: "a", y: "b" })],
    ["an RSA key", JSON.stringify({ kty: "RSA", n: "x", e: "AQAB" })],
  ])("refuses %s", (_what, jwk) => {
    expect(() => canonicalPublicKey(jwk)).toThrow(errorMSG.invalidInspectorKey);
  });

  it("refuses an inspector row of another election", async () => {
    const { pub } = jwkPair();
    await expect(
      setInspectorKey({ electionId: "e2", publicKeyJwk: JSON.stringify(pub) }, inspector, inspectorPerson)
    ).rejects.toThrow(errorMSG.notElectionInspector);
  });
});

describe("the setInspectorKey action", () => {
  it("refuses a signed-in person who does not inspect the election, even an admin", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      success: true,
      message: "ok",
      person: { id: "admin-1", role: "ADMIN" },
    });
    mockDb.electionInspector.findUnique.mockResolvedValue(null);
    const { pub } = jwkPair();
    expect(
      await setInspectorKeyAction({ electionId: "e1", publicKeyJwk: JSON.stringify(pub) })
    ).toEqual({ success: false, message: errorMSG.notElectionInspector });
    expect(mockDb.electionInspector.updateMany).not.toHaveBeenCalled();
  });

  it("runs for the inspector, with the row from the session", async () => {
    (verifyToken as jest.Mock).mockResolvedValue({
      success: true,
      message: "ok",
      person: { id: "p1", role: "USER", firstName: "مهناز", lastName: "کریمی" },
    });
    mockDb.electionInspector.findUnique.mockResolvedValue(inspector);
    const { pub } = jwkPair();
    const result = await setInspectorKeyAction({ electionId: "e1", publicKeyJwk: JSON.stringify(pub) });
    expect(result.success).toBe(true);
    expect(mockDb.electionInspector.findUnique).toHaveBeenCalledWith({
      where: { electionId_personId: { electionId: "e1", personId: "p1" } },
    });
  });
});

describe("the inspector page reads", () => {
  it("lists only the person's own inspections, with the other inspectors", async () => {
    mockDb.electionInspector.findMany.mockResolvedValue([
      {
        keySetAt: null,
        election: {
          id: "e1",
          title: "انتخابات",
          status: "DRAFT",
          opensAt: now,
          closesAt: now,
          createdAt: now,
          inspectors: [
            { personId: "p1", personName: "مهناز کریمی" },
            { personId: "p2", personName: "داوود فرهمند" },
          ],
        },
      },
    ]);
    const rows = await listMyInspections("p1");
    expect(mockDb.electionInspector.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { personId: "p1" } })
    );
    expect(rows).toEqual([
      expect.objectContaining({ electionId: "e1", keySetAt: null, others: ["داوود فرهمند"] }),
    ]);
  });

  it("shows key status but never the keys", async () => {
    mockDb.election.findUnique.mockResolvedValue({
      id: "e1",
      title: "انتخابات",
      status: "DRAFT",
      opensAt: now,
      closesAt: now,
      inspectors: [
        { id: "i1", personName: "مهناز کریمی", keySetAt: now },
        { id: "i2", personName: "داوود فرهمند", keySetAt: null },
      ],
    });
    const view = await getInspectorElection("e1", "i1");
    expect(view.me).toEqual({ inspectorId: "i1", personName: "مهناز کریمی", keySetAt: now });
    expect(view.inspectors.map((i) => i.isMe)).toEqual([true, false]);
    const select = mockDb.election.findUnique.mock.calls[0][0].select;
    expect(select.inspectors.select).not.toHaveProperty("publicKey");
  });
});

describe("the key file", () => {
  it("is named after the election and the inspector, without characters file systems refuse", () => {
    expect(keyFileName("انتخابات ۱۴۰۶/۱۴۰۷: هیئت مدیره", "مهناز کریمی")).toBe(
      "کلید بازرس - انتخابات ۱۴۰۶ ۱۴۰۷ هیئت مدیره - مهناز کریمی.json"
    );
  });

  it("reads back only a key file", () => {
    const file = {
      type: "ferdowsi-election-inspector-key",
      version: 1,
      electionId: "e1",
      electionTitle: "t",
      inspectorId: "i1",
      inspectorName: "n",
      createdAt: now.toISOString(),
      publicKeyJwk: "{}",
      privateKeyJwk: "{}",
    };
    expect(parseKeyFile(JSON.stringify(file))).toEqual(file);
    expect(parseKeyFile("{}")).toBeNull();
    expect(parseKeyFile("not json")).toBeNull();
  });
});
