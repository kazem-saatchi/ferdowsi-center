import { db } from "@/lib/db";
import { buildMinutes, Minutes, weightNumber } from "@/lib/election/minutes";
import { participationRows, PARTICIPATION_COLUMNS } from "@/lib/election/participation";
import {
  computeResults,
  ElectionResults,
  listParticipation,
  ParticipationVoter,
} from "@/server/elections/results";
import { errorMSG } from "@/utils/messages";
import type { DbMock } from "./dbMock";

jest.mock("@/lib/db", () => ({ db: require("./dbMock").makeDbMock() }));

const mockDb = db as unknown as DbMock;
const at = new Date("2027-01-12T16:30:00Z"); // 1405/10/22 20:00 in Tehran
const printed = new Date("2027-01-13T06:30:00Z");

const cand = (id: string, personName: string, extra: object = {}) => ({
  id,
  personName,
  ownerName: personName,
  isRepresentative: false,
  plaques: [100],
  withdrawn: false,
  ...extra,
});

function results(over: Partial<ElectionResults> = {}): ElectionResults {
  const counted = computeResults({
    quorumPercent: 50,
    races: [
      {
        id: "r1",
        title: "هیئت مدیره",
        seats: 1,
        alternates: 1,
        candidates: [
          cand("c1", "مهدی رستگار"),
          cand("c2", "حسین کاویانی", { isRepresentative: true, ownerName: "گلاره سعیدی" }),
          cand("c3", "آرین سلطانی"),
          cand("c9", "انصرافی", { withdrawn: true }),
        ],
      },
    ],
    tallies: [
      { raceId: "r1", key: "c1", weight: 4, ballots: 2 },
      { raceId: "r1", key: "c2", weight: 2, ballots: 1 },
      { raceId: "r1", key: "c3", weight: 2, ballots: 1 },
      { raceId: "r1", key: "c9", weight: 0, ballots: 0 },
      { raceId: "r1", key: "BLANK", weight: 1, ballots: 1 },
    ],
    voters: [
      { weight: 3, votedAt: at, channel: "ONLINE", annulledAt: null, revoteAllowed: false },
      { weight: 1, votedAt: at, channel: "PROXY", annulledAt: null, revoteAllowed: false },
      { weight: 1, votedAt: at, channel: "IN_PERSON", annulledAt: null, revoteAllowed: false },
      { weight: 5, votedAt: null, channel: null, annulledAt: null, revoteAllowed: false },
    ],
    ballots: { counted: 3, annulled: 1, allBlank: 1 },
    choices: [
      { ballotId: "x", candidateId: "c1" },
      { ballotId: "x", candidateId: "c2" },
      { ballotId: "y", candidateId: "c1" },
      { ballotId: "y", candidateId: "c3" },
    ],
  });
  return {
    election: {
      id: "e1",
      title: "انتخابات هیئت مدیره",
      status: "CLOSED",
      weighting: "PER_UNIT",
      quorumPercent: 50,
      opensAt: at,
      closesAt: at,
      openedAt: at,
      closedAt: at,
      closedByName: "سمیرا احمدی",
      publishedAt: null,
    },
    inspectors: ["مهناز کریمی", "داوود فرهمند"],
    annulments: [
      {
        voterId: "v9",
        personName: "فرهاد زمانی",
        plaques: [402, 403],
        reason: "کس دیگری با لینک او رأی داد",
        annulledAt: at,
        annulledBy: "مهناز کریمی",
        revoteAllowed: true,
        revoted: false,
      },
    ],
    ...counted,
    ...over,
  };
}

/** The value next to `label` in any "label | value" table. */
const value = (minutes: Minutes, label: string) =>
  minutes.tables.flatMap((t) => (t.head ? [] : t.rows)).find((row) => row[0] === label)?.[1];

/** A cell that mixes Persian words with digits: jsPDF prints it out of
 *  order. Digits with separators only ("۴۰۲، ۴۰۳", "۵۰.۰٪") are fine. */
const mixed = (cell: string) =>
  /[\u0600-\u06ff]/.test(cell.replace(/[۰-۹٫٪،]/g, "")) && /[0-9۰-۹]/.test(cell);

describe("buildMinutes", () => {
  it("has the title, the dates and the weighting", () => {
    const minutes = buildMinutes(results(), printed);
    expect(minutes.title).toBe("صورتجلسه‌ی انتخابات");
    expect(minutes.subtitle).toBe("انتخابات هیئت مدیره");
    expect(value(minutes, "پایان رأی‌گیری")).toBe("۱۴۰۵/۱۰/۲۲ ۲۰:۰۰");
    expect(value(minutes, "بستن و شمارش توسط")).toBe("سمیرا احمدی");
    expect(value(minutes, "روش وزن‌دهی")).toBe("هر واحد یک رأی");
    expect(minutes.printedAt).toBe("۱۴۰۵/۱۰/۲۳ ۱۰:۰۰");
  });

  it("has the voters, weights and turnout against quorum", () => {
    const minutes = buildMinutes(results(), printed);
    expect(value(minutes, "کل رأی‌دهندگان (نفر)")).toBe("۴");
    expect(value(minutes, "کل وزن (واحد)")).toBe("۱۰");
    expect(value(minutes, "وزن رأی‌های شمرده‌شده (واحد)")).toBe("۵");
    expect(value(minutes, "مشارکت وزنی")).toBe("۵۰.۰٪");
    expect(value(minutes, "نتیجه")).toBe("حد نصاب حاصل شد");
    expect(value(minutes, "رأی وکالتی (نفر)")).toBe("۱");
    expect(value(minutes, "برگه‌ی تمام‌سفید")).toBe("۱");
    expect(value(minutes, "رأی باطل‌شده (شمرده نشد)")).toBe("۱");
    expect(value(minutes, "بررسی درستی شمارش")).toBe("همه درست");
  });

  it("lists each race with elected, alternates, ties, blank and withdrawn", () => {
    const minutes = buildMinutes(results(), printed);
    const ranking = minutes.tables.find((t) => t.head?.[1] === "نامزد")!;
    expect(ranking.rows).toEqual([
      ["۱", "مهدی رستگار", "۴", "۲", "۸۰.۰٪", "منتخب"],
      ["۲", "آرین سلطانی", "۲", "۱", "۴۰.۰٪", "تساوی"],
      ["۲", "حسین کاویانی ـ نماینده‌ی گلاره سعیدی", "۲", "۱", "۴۰.۰٪", "تساوی"],
    ]);
    expect(value(minutes, "تساوی در آخرین جایگاه علی‌البدل")).toBe("آرین سلطانی، حسین کاویانی");
    expect(value(minutes, "جایگاه‌های مورد تساوی")).toBe("۱");
    expect(value(minutes, "تصمیم جلسه درباره‌ی تساوی")).toBe("");
    expect(value(minutes, "رأی سفید (برگه)")).toBe("۱");
    expect(value(minutes, "انصراف (از شمارش حذف شد)")).toBe("انصرافی");
  });

  it("lists every annulment with owner, reason, inspector and revote", () => {
    const minutes = buildMinutes(results(), printed);
    expect(value(minutes, "تعداد")).toBe("۱");
    const annulled = minutes.tables.find((t) => t.head?.[0] === "مالک")!;
    expect(annulled.rows).toEqual([
      [
        "فرهاد زمانی",
        "۴۰۲، ۴۰۳",
        "کس دیگری با لینک او رأی داد",
        "مهناز کریمی",
        "مجاز",
        "۱۴۰۵/۱۰/۲۲ ۲۰:۰۰",
      ],
    ]);
  });

  it("says so when nothing was annulled", () => {
    const minutes = buildMinutes(results({ annulments: [] }), printed);
    expect(value(minutes, "تعداد")).toBe("۰");
    expect(minutes.tables.find((t) => t.head?.[0] === "مالک")).toBeUndefined();
  });

  it("has a signature line per inspector, and for the meeting", () => {
    expect(buildMinutes(results(), printed).signatures).toEqual([
      { name: "مهناز کریمی", role: "بازرس انتخابات" },
      { name: "داوود فرهمند", role: "بازرس انتخابات" },
      { name: "", role: "رئیس جلسه" },
      { name: "", role: "منشی جلسه" },
    ]);
  });

  it("names the unit for area weighting and keeps numbers apart from words", () => {
    const base = results();
    const minutes = buildMinutes(
      { ...base, election: { ...base.election, weighting: "BY_AREA" } },
      printed
    );
    expect(value(minutes, "کل وزن (متر مربع)")).toBe("۱۰");
    expect(value(minutes, "روش وزن‌دهی")).toBe("بر اساس متراژ");
    const cells = minutes.tables.flatMap((t) => [...(t.head ?? []), ...t.rows.flat()]);
    // Labels hold a unit in brackets, never a number; values never mix.
    expect(cells.filter(mixed)).toEqual([]);
  });

  it("writes weights to one decimal", () => {
    expect(weightNumber(37.44)).toBe("۳۷٫۴");
    expect(weightNumber(1200)).toBe("۱,۲۰۰");
  });
});

describe("participation", () => {
  const VOTERS: ParticipationVoter[] = [
    {
      id: "v2",
      personName: "مهدی رستگار",
      plaques: [104, 105],
      weight: 2,
      votedAt: at,
      channel: "ONLINE",
      annulledAt: null,
      annulReason: null,
      revoteAllowed: false,
      earlierAnnulments: [],
    },
    {
      id: "v1",
      personName: "حسین کاویانی",
      plaques: [212],
      weight: 1,
      votedAt: null,
      channel: null,
      annulledAt: null,
      annulReason: null,
      revoteAllowed: false,
      earlierAnnulments: [],
    },
    {
      id: "v3",
      personName: "فرهاد زمانی",
      plaques: [402],
      weight: 1,
      votedAt: at,
      channel: "PROXY",
      annulledAt: at,
      annulReason: "وکالت‌نامه جعلی بود",
      revoteAllowed: false,
      earlierAnnulments: [],
    },
  ];

  it("has one row per voter: plaques, weight, voted, channel, Tehran time, annulment", () => {
    expect(participationRows(VOTERS)).toEqual([
      {
        index: 1,
        personName: "حسین کاویانی",
        plaques: "212",
        weight: 1,
        voted: "خیر",
        channel: "",
        votedAt: "",
        annulled: "",
        annulReason: "",
      },
      {
        index: 2,
        personName: "فرهاد زمانی",
        plaques: "402",
        weight: 1,
        voted: "بله",
        channel: "وکالتی",
        votedAt: "1405/10/22 20:00",
        annulled: "بله",
        annulReason: "وکالت‌نامه جعلی بود",
      },
      {
        index: 3,
        personName: "مهدی رستگار",
        plaques: "104, 105",
        weight: 2,
        voted: "بله",
        channel: "آنلاین",
        votedAt: "1405/10/22 20:00",
        annulled: "",
        annulReason: "",
      },
    ]);
  });

  it("has no column for choices", () => {
    const headers = PARTICIPATION_COLUMNS.map((c) => c.header).join(" ");
    expect(headers).not.toMatch(/نامزد|انتخاب|کد رهگیری/);
  });

  it("reads voters only, and refuses a draft", async () => {
    mockDb.election.findUnique.mockResolvedValue({ status: "DRAFT" });
    await expect(listParticipation("e1")).rejects.toThrow(errorMSG.electionNotStarted);

    mockDb.election.findUnique.mockResolvedValue({ status: "OPEN" });
    mockDb.electionVoter.findMany.mockResolvedValue(
      VOTERS.map(({ earlierAnnulments: _none, ...voter }) => voter)
    );
    mockDb.electionAccessLog.findMany.mockResolvedValue([]);
    await expect(listParticipation("e1")).resolves.toEqual(VOTERS);
    expect(mockDb.ballot.findMany).not.toHaveBeenCalled();
    expect(mockDb.ballotChoice.findMany).not.toHaveBeenCalled();
  });
});
