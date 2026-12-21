import { randomBytes } from "crypto";
import { db } from "@/lib/db";
import {
  exportSmsLinks,
  reissueLink,
  revealLink,
  siteUrl,
  smsExportRows,
} from "@/server/elections/links";
import { listLinkVoters } from "@/server/elections/queries";
import { decryptToken, encryptToken, hashToken } from "@/server/elections/tokens";
import { internationalMobile, normalizeMobile } from "@/server/persons/phone";
import { linkStatus } from "@/lib/election/linkStatus";
import { smsParts } from "@/lib/election/template";
import { formatTehranDateTime } from "@/utils/localeDate";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));

const mockDb = db as unknown as DbMock;
const actor = { id: "admin-1", firstName: "کیوان", lastName: "مرادی" };
const now = new Date("2027-01-04T07:50:00Z");
const TOKEN = "Xk3m9QpL2vT8bW1nR5yZcA";
// One key for the whole file: the voters below are encrypted when declared.
const KEY = randomBytes(32).toString("base64");
process.env.ELECTION_TOKEN_KEY = KEY;

const election = {
  id: "e1",
  status: "OPEN",
  closesAt: new Date("2027-01-12T16:30:00Z"),
  messageTemplate: "{name}، واحد {plaques}: {link} تا {closesAt}",
};

function voter(over: Record<string, unknown> = {}) {
  return {
    id: "v1",
    electionId: "e1",
    personName: "حسین کاویانی",
    plaques: [212, 213, 214],
    phone: "۰۹۳۵ ۲۲۰ ۷۷۱۴",
    tokenCipher: encryptToken(TOKEN),
    tokenVersion: 1,
    firstSentAt: null,
    lastSentAt: null,
    sendCount: 0,
    firstOpenedAt: null,
    votedAt: null,
    annulledAt: null,
    revoteAllowed: false,
    channel: null,
    election,
    ...over,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.ELECTION_TOKEN_KEY = KEY;
  process.env.NEXT_PUBLIC_SITE_URL = "https://ferdowsi-center.ir/";
  mockDb.electionVoter.updateMany.mockResolvedValue({ count: 1 });
  mockDb.electionAccessLog.create.mockResolvedValue({});
});

afterAll(() => {
  delete process.env.ELECTION_TOKEN_KEY;
  delete process.env.NEXT_PUBLIC_SITE_URL;
});

describe("phone numbers", () => {
  it.each([
    ["09124183307", "09124183307"],
    ["0912 418 3307", "09124183307"],
    ["+98 912 418 3307", "09124183307"],
    ["+989124183307", "09124183307"],
    ["00989124183307", "09124183307"],
    ["989124183307", "09124183307"],
    ["9124183307", "09124183307"],
    ["۰۹۱۲۴۱۸۳۳۰۷", "09124183307"],
    ["٠٩١٢٤١٨٣٣٠٧", "09124183307"],
    ["0912-418-3307", "09124183307"],
  ])("reads %s as a mobile", (raw, national) => {
    expect(normalizeMobile(raw)).toBe(national);
    expect(internationalMobile(raw)).toBe("98" + national.slice(1));
  });

  it.each(["", null, undefined, "021 6645 2210", "0912 77 41", "08124183307", "091241833071", "abc"])(
    "refuses %p",
    (raw) => {
      expect(normalizeMobile(raw)).toBeNull();
      expect(internationalMobile(raw)).toBeNull();
    }
  );
});

describe("the site address", () => {
  it("drops a trailing slash", () => {
    expect(siteUrl()).toBe("https://ferdowsi-center.ir");
  });

  it.each([undefined, "", "ferdowsi-center.ir", "ftp://x.ir"])("refuses %p with a clear error", (value) => {
    if (value === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
    else process.env.NEXT_PUBLIC_SITE_URL = value;
    expect(() => siteUrl()).toThrow(errorMSG.siteUrlMissing);
  });
});

describe("link status", () => {
  const base = { lastSentAt: null, firstOpenedAt: null, votedAt: null, annulledAt: null, revoteAllowed: false };
  it("goes not sent → sent → opened → voted, and annulled wins", () => {
    expect(linkStatus(base)).toBe("NOT_SENT");
    expect(linkStatus({ ...base, lastSentAt: now })).toBe("SENT");
    expect(linkStatus({ ...base, lastSentAt: now, firstOpenedAt: now })).toBe("OPENED");
    expect(linkStatus({ ...base, firstOpenedAt: now })).toBe("OPENED");
    expect(linkStatus({ ...base, firstOpenedAt: now, votedAt: now })).toBe("VOTED");
    expect(linkStatus({ ...base, votedAt: now, annulledAt: now })).toBe("ANNULLED");
  });

  it("shows a vote annulled with a revote by its new link: not sent, then onwards", () => {
    const revote = { ...base, annulledAt: now, revoteAllowed: true };
    expect(linkStatus(revote)).toBe("NOT_SENT");
    expect(linkStatus({ ...revote, lastSentAt: now })).toBe("SENT");
    expect(linkStatus({ ...revote, lastSentAt: now, votedAt: now })).toBe("VOTED");
  });

  it("lists voters without their token, hash or cipher", async () => {
    mockDb.electionVoter.findMany.mockResolvedValue([voter({ lastSentAt: now, sendCount: 2 })]);
    const [row] = await listLinkVoters("e1");
    expect(row).toMatchObject({ status: "SENT", mobile: "09352207714", canSend: true, sendCount: 2 });
    const select = mockDb.electionVoter.findMany.mock.calls[0][0].select;
    expect(select).not.toHaveProperty("tokenCipher");
    expect(select).not.toHaveProperty("tokenHash");
  });
});

describe("copy and WhatsApp", () => {
  it("copy builds the message from the template, counts the send and logs LINK_COPIED", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(voter());
    const result = await revealLink({ voterId: "v1" }, "COPY", actor, now);
    expect(result.text).toBe(
      `حسین کاویانی، واحد ۲۱۲، ۲۱۳ و ۲۱۴: https://ferdowsi-center.ir/v/${TOKEN} تا ${formatTehranDateTime(election.closesAt)}`
    );
    expect(result.url).toBeUndefined();
    expect(mockDb.electionVoter.updateMany).toHaveBeenCalledWith({
      where: { id: "v1", tokenVersion: 1 },
      data: { firstSentAt: now, lastSentAt: now, sendCount: { increment: 1 } },
    });
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data).toMatchObject({
      electionId: "e1",
      voterId: "v1",
      event: "LINK_COPIED",
      actorId: "admin-1",
      meta: { actorName: "کیوان مرادی", personName: "حسین کاویانی" },
    });
    // The log never holds the link.
    expect(JSON.stringify(mockDb.electionAccessLog.create.mock.calls)).not.toContain(TOKEN);
  });

  it("keeps the first send time on later sends", async () => {
    const first = new Date("2027-01-04T07:00:00Z");
    mockDb.electionVoter.findUnique.mockResolvedValue(voter({ firstSentAt: first, sendCount: 1 }));
    await revealLink({ voterId: "v1" }, "COPY", actor, now);
    expect(mockDb.electionVoter.updateMany.mock.calls[0][0].data.firstSentAt).toBe(first);
  });

  it("WhatsApp gives a wa.me address with the encoded message and logs LINK_WHATSAPP", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(voter());
    const result = await revealLink({ voterId: "v1" }, "WHATSAPP", actor, now);
    expect(result.url).toBe(`https://wa.me/989352207714?text=${encodeURIComponent(result.text)}`);
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data.event).toBe("LINK_WHATSAPP");
    expect(mockDb.electionVoter.updateMany).toHaveBeenCalled();
  });

  it("WhatsApp refuses a voter without a mobile, and logs nothing", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(voter({ phone: "021 6645 2210" }));
    await expect(revealLink({ voterId: "v1" }, "WHATSAPP", actor, now)).rejects.toThrow(
      errorMSG.voterNoMobile
    );
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it("refuses a voter who has voted", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(voter({ votedAt: now }));
    await expect(revealLink({ voterId: "v1" }, "COPY", actor, now)).rejects.toThrow(
      errorMSG.voterAlreadyVoted
    );
  });

  it("allows a voter whose annulled vote may be cast again", async () => {
    // An annulment with a revote clears votedAt (ELEC-14).
    mockDb.electionVoter.findUnique.mockResolvedValue(
      voter({ votedAt: null, annulledAt: now, revoteAllowed: true })
    );
    await expect(revealLink({ voterId: "v1" }, "COPY", actor, now)).resolves.toBeDefined();
  });

  it("refuses a voter who has voted again after a revote", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(
      voter({ votedAt: now, annulledAt: now, revoteAllowed: true })
    );
    await expect(revealLink({ voterId: "v1" }, "COPY", actor, now)).rejects.toThrow(
      errorMSG.voterAlreadyVoted
    );
  });

  it.each(["CLOSED", "PUBLISHED", "CANCELLED"])("refuses when the election is %s", async (status) => {
    mockDb.electionVoter.findUnique.mockResolvedValue(voter({ election: { ...election, status } }));
    await expect(revealLink({ voterId: "v1" }, "COPY", actor, now)).rejects.toThrow(
      errorMSG.linksOnlyOpen
    );
  });

  it("refuses when the link was replaced since it was read", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(voter());
    mockDb.electionVoter.updateMany.mockResolvedValue({ count: 0 });
    await expect(revealLink({ voterId: "v1" }, "COPY", actor, now)).rejects.toThrow(
      errorMSG.linkChanged
    );
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });

  it("refuses without the site address", async () => {
    delete process.env.NEXT_PUBLIC_SITE_URL;
    mockDb.electionVoter.findUnique.mockResolvedValue(voter());
    await expect(revealLink({ voterId: "v1" }, "COPY", actor, now)).rejects.toThrow(
      errorMSG.siteUrlMissing
    );
    expect(mockDb.electionVoter.updateMany).not.toHaveBeenCalled();
  });
});

describe("a new link", () => {
  it("makes a new token, bumps the version, clears sent and opened, and logs the reason", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(
      voter({ lastSentAt: now, firstOpenedAt: now, tokenVersion: 2 })
    );
    await reissueLink({ voterId: "v1", reason: "احتمال افشای لینک" }, actor);
    const call = mockDb.electionVoter.updateMany.mock.calls[0][0];
    expect(call.where).toEqual({ id: "v1", tokenVersion: 2, votedAt: null });
    const token = decryptToken(call.data.tokenCipher);
    expect(token).not.toBe(TOKEN);
    expect(call.data.tokenHash).toBe(hashToken(token));
    expect(call.data).toMatchObject({
      tokenVersion: { increment: 1 },
      lastSentAt: null,
      firstOpenedAt: null,
    });
    expect(call.data).not.toHaveProperty("phone");
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data).toMatchObject({
      event: "LINK_REISSUED",
      voterId: "v1",
      actorId: "admin-1",
      meta: { reason: "احتمال افشای لینک", tokenVersion: 3, lastSentAt: now.toISOString() },
    });
  });

  it("takes a new mobile in any form, normalised", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(voter());
    await reissueLink({ voterId: "v1", reason: "شماره عوض شده", newPhone: "+98 912 601 7720" }, actor);
    expect(mockDb.electionVoter.updateMany.mock.calls[0][0].data.phone).toBe("09126017720");
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data.meta).toMatchObject({
      oldPhone: "۰۹۳۵ ۲۲۰ ۷۷۱۴",
      newPhone: "09126017720",
    });
  });

  it("refuses a new mobile that is not one", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(voter());
    await expect(
      reissueLink({ voterId: "v1", reason: "شماره عوض شده", newPhone: "021 6645" }, actor)
    ).rejects.toThrow(errorMSG.invalidNewMobile);
  });

  it("needs a reason", async () => {
    await expect(reissueLink({ voterId: "v1", reason: " " }, actor)).rejects.toThrow(
      errorMSG.reissueReasonRequired
    );
  });

  it("is refused once the voter has voted", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(voter({ votedAt: now }));
    await expect(reissueLink({ voterId: "v1", reason: "احتمال افشا" }, actor)).rejects.toThrow(
      errorMSG.voterAlreadyVoted
    );
    expect(mockDb.electionVoter.updateMany).not.toHaveBeenCalled();
  });

  it("is refused when a vote or another reissue came in between", async () => {
    mockDb.electionVoter.findUnique.mockResolvedValue(voter());
    mockDb.electionVoter.updateMany.mockResolvedValue({ count: 0 });
    await expect(reissueLink({ voterId: "v1", reason: "احتمال افشا" }, actor)).rejects.toThrow(
      errorMSG.linkChanged
    );
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });
});

describe("the sms.ir export", () => {
  const voters = [
    voter({ personName: "الف", plaques: [1], phone: "09121111111", tokenCipher: encryptToken("A".repeat(22)) }),
    voter({ personName: "ب", plaques: [2], phone: "09122222222", lastSentAt: now, tokenCipher: encryptToken("B".repeat(22)) }),
    voter({ personName: "پ", plaques: [3], phone: "09123333333", votedAt: now, tokenCipher: encryptToken("C".repeat(22)) }),
    voter({ personName: "ت", plaques: [4], phone: "", tokenCipher: encryptToken("D".repeat(22)) }),
  ];
  const base = "https://ferdowsi-center.ir";

  it("uses the current tokens, one row per voter with a mobile", () => {
    const { rows, skipped } = smsExportRows(voters, "ALL", "{name} {link}", election, base);
    expect(rows.map((r) => r.mobile)).toEqual(["09121111111", "09122222222", "09123333333"]);
    expect(rows[0]).toEqual({
      mobile: "09121111111",
      message: `الف ${base}/v/${"A".repeat(22)}`,
      name: "الف",
      plaques: [1],
    });
    expect(skipped).toBe(1);
  });

  it("filters: not sent, and not voted for reminders", () => {
    const names = (filter: "NOT_SENT" | "NOT_VOTED") =>
      smsExportRows(voters, filter, "{name}", election, base).rows.map((r) => r.name);
    expect(names("NOT_SENT")).toEqual(["الف"]);
    expect(names("NOT_VOTED")).toEqual(["الف", "ب"]);
  });

  it("reports the longest message with its SMS parts", () => {
    const { longest } = smsExportRows(voters, "ALL", "{name} {link}", election, base);
    expect(longest).toEqual({ name: "الف", ...smsParts(`الف ${base}/v/${"A".repeat(22)}`) });
  });

  it("counts Persian SMS parts: 70 in one, 67 per part beyond", () => {
    expect(smsParts("س".repeat(70))).toEqual({ chars: 70, parts: 1 });
    expect(smsParts("س".repeat(71))).toEqual({ chars: 71, parts: 2 });
    expect(smsParts("س".repeat(134))).toEqual({ chars: 134, parts: 2 });
    expect(smsParts("س".repeat(135))).toEqual({ chars: 135, parts: 3 });
  });

  it("uses the reminder typed in the dialog, logs LINKS_EXPORTED and leaves the sent fields alone", async () => {
    mockDb.election.findUnique.mockResolvedValue(election);
    mockDb.electionVoter.findMany.mockResolvedValue(voters);
    const result = await exportSmsLinks(
      { electionId: "e1", filter: "NOT_VOTED", reminderTemplate: "یادآوری {name}: {link}" },
      actor
    );
    expect(result.rows.map((r) => r.message)).toEqual([
      `یادآوری الف: ${base}/v/${"A".repeat(22)}`,
      `یادآوری ب: ${base}/v/${"B".repeat(22)}`,
    ]);
    expect(mockDb.electionAccessLog.create.mock.calls[0][0].data).toMatchObject({
      event: "LINKS_EXPORTED",
      actorId: "admin-1",
      meta: { filter: "NOT_VOTED", count: 2, skipped: 1, reminder: true },
    });
    expect(mockDb.electionVoter.updateMany).not.toHaveBeenCalled();
  });

  it("uses the election's message without a reminder", async () => {
    mockDb.election.findUnique.mockResolvedValue(election);
    mockDb.electionVoter.findMany.mockResolvedValue([voters[0]]);
    const result = await exportSmsLinks({ electionId: "e1", filter: "ALL", reminderTemplate: null }, actor);
    expect(result.rows[0].message).toContain("الف، واحد ۱:");
  });

  it("refuses an empty file and a closed election", async () => {
    mockDb.election.findUnique.mockResolvedValue(election);
    mockDb.electionVoter.findMany.mockResolvedValue([voters[3]]);
    await expect(
      exportSmsLinks({ electionId: "e1", filter: "ALL", reminderTemplate: null }, actor)
    ).rejects.toThrow(errorMSG.smsExportEmpty);
    mockDb.election.findUnique.mockResolvedValue({ ...election, status: "CLOSED" });
    await expect(
      exportSmsLinks({ electionId: "e1", filter: "ALL", reminderTemplate: null }, actor)
    ).rejects.toThrow(errorMSG.linksOnlyOpen);
    expect(mockDb.electionAccessLog.create).not.toHaveBeenCalled();
  });
});
