// The صورتجلسه (ELEC-11): what the minutes PDF says, built from the results as
// plain tables of text. utils/electionMinutesPdf.ts only lays them out, so
// the content is tested here without a PDF. Client-safe (type-only imports).
//
// jsPDF has no bidi support: a cell that mixes Persian words with digits
// prints in the wrong order ("۲ ماه" comes out "ماه ۲"). So every cell here is
// either words or a number, never both, and units go in the label instead
// ("وزن (متر مربع)").

import type { VoteWeighting } from "@prisma/client";
import type {
  CandidateResult,
  ElectionResults,
  Outcome,
  TieBoundary,
} from "@/server/elections/results";
import { formatNumber, toPersianDigits } from "@/utils/formatNumber";
import { formatTehranDateTime } from "@/utils/localeDate";
import { WEIGHTING_LABEL } from "./labels";

export interface MinutesTable {
  heading?: string;
  /** Column titles; none for a two-column "label | value" table. */
  head?: string[];
  rows: string[][];
}

export interface Minutes {
  title: string;
  subtitle: string;
  tables: MinutesTable[];
  /** One signature line each. */
  signatures: { name: string; role: string }[];
  printedAt: string;
}

/** A weight as a bare number: whole units, or square metres to one decimal. */
export function weightNumber(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const [whole, fraction] = rounded.toString().split(".");
  return formatNumber(Number(whole)) + (fraction ? `٫${toPersianDigits(fraction)}` : "");
}

const percent = (share: number) => `${toPersianDigits((share * 100).toFixed(1))}٪`;
const count = (n: number) => toPersianDigits(n);

/** The unit, for labels: "(واحد)" or "(متر مربع)". */
export function weightUnit(weighting: VoteWeighting): string {
  return weighting === "BY_AREA" ? "(متر مربع)" : "(واحد)";
}

export const OUTCOME_LABEL: Record<Outcome, string> = {
  ELECTED: "منتخب",
  ALTERNATE: "علی‌البدل",
  TIE: "تساوی",
  OTHER: "—",
};

const TIE_LABEL: Record<TieBoundary, string> = {
  SEAT: "تساوی در آخرین کرسی",
  ALTERNATE: "تساوی در آخرین جایگاه علی‌البدل",
};

function candidateName(c: CandidateResult): string {
  return c.isRepresentative ? `${c.personName} ـ نماینده‌ی ${c.ownerName}` : c.personName;
}

/** Plaques for a PDF cell: digits and commas only. */
export function plaqueCell(plaques: number[]): string {
  return plaques.map((p) => toPersianDigits(p)).join("، ");
}

export function buildMinutes(results: ElectionResults, printedAt: Date): Minutes {
  const { election, turnout, ballots } = results;
  const unit = weightUnit(election.weighting);
  const weightShare = turnout.totalWeight > 0 ? turnout.votedWeight / turnout.totalWeight : 0;
  const voterShare = turnout.voters > 0 ? turnout.votedVoters / turnout.voters : 0;
  const tables: MinutesTable[] = [];

  tables.push({
    heading: "مشخصات",
    rows: [
      ["عنوان", election.title],
      ["آغاز رأی‌گیری", formatTehranDateTime(election.opensAt)],
      ["پایان رأی‌گیری", formatTehranDateTime(election.closesAt)],
      ...(election.closedAt ? [["بستن و شمارش", formatTehranDateTime(election.closedAt)]] : []),
      ...(election.closedByName ? [["بستن و شمارش توسط", election.closedByName]] : []),
      ["روش وزن‌دهی", WEIGHTING_LABEL[election.weighting]],
      ["بازرسان", results.inspectors.length ? results.inspectors.join("، ") : "—"],
    ],
  });

  tables.push({
    heading: "مشارکت",
    rows: [
      ["کل رأی‌دهندگان (نفر)", formatNumber(turnout.voters)],
      [`کل وزن ${unit}`, weightNumber(turnout.totalWeight)],
      ["رأی‌دهندگانی که رأی دادند (نفر)", formatNumber(turnout.votedVoters)],
      [`وزن رأی‌های شمرده‌شده ${unit}`, weightNumber(turnout.votedWeight)],
      ["مشارکت وزنی", percent(weightShare)],
      ["مشارکت نفری", percent(voterShare)],
      ["حد نصاب", `${toPersianDigits(turnout.quorumPercent)}٪`],
      [`حد نصاب ${unit}`, weightNumber(turnout.quorumWeight)],
      ["نتیجه", turnout.quorumMet ? "حد نصاب حاصل شد" : "حد نصاب حاصل نشد"],
      ["رأی آنلاین (نفر)", count(turnout.byChannel.ONLINE.voters)],
      ["رأی حضوری (نفر)", count(turnout.byChannel.IN_PERSON.voters)],
      ["رأی وکالتی (نفر)", count(turnout.byChannel.PROXY.voters)],
      ["برگه‌ی تمام‌سفید", count(ballots.allBlank)],
      ["رأی باطل‌شده (شمرده نشد)", count(ballots.annulled)],
      ["بررسی درستی شمارش", results.checksOk ? "همه درست" : "ناهمخوانی دارد"],
    ],
  });

  for (const race of results.races) {
    tables.push({
      heading: race.title,
      rows: [
        ["کرسی", count(race.seats)],
        ["علی‌البدل", count(race.alternates)],
        ["برگه‌ی با انتخاب", count(race.ballotsWithChoice)],
        ["رأی سفید (برگه)", count(race.blank.ballots)],
        [`رأی سفید ${unit}`, weightNumber(race.blank.weight)],
        ...race.ties.flatMap((tie) => [
          [TIE_LABEL[tie.boundary], tie.names.join("، ")],
          ["جایگاه‌های مورد تساوی", count(tie.places)],
        ]),
        ...(race.ties.length ? [["تصمیم جلسه درباره‌ی تساوی", ""]] : []),
        ...(race.withdrawn.length
          ? [["انصراف (از شمارش حذف شد)", race.withdrawn.map((c) => c.personName).join("، ")]]
          : []),
      ],
    });
    tables.push({
      head: ["رتبه", "نامزد", `وزن ${unit}`, "برگه", "درصد", "نتیجه"],
      rows: race.ranked.map((c) => [
        count(c.rank),
        candidateName(c),
        weightNumber(c.weight),
        count(c.ballots),
        percent(c.share),
        OUTCOME_LABEL[c.outcome],
      ]),
    });
  }

  tables.push({
    heading: "آرای باطل‌شده",
    rows: [["تعداد", count(results.annulments.length)]],
  });
  if (results.annulments.length) {
    tables.push({
      head: ["مالک", "پلاک", "دلیل", "ابطال توسط", "رأی مجدد", "تاریخ ابطال"],
      rows: results.annulments.map((a) => [
        a.personName,
        plaqueCell(a.plaques),
        a.reason ?? "—",
        a.annulledBy ?? "—",
        a.revoteAllowed ? (a.revoted ? "مجاز، دوباره رأی داد" : "مجاز") : "مجاز نیست",
        a.annulledAt ? formatTehranDateTime(a.annulledAt) : "—",
      ]),
    });
  }

  return {
    title: "صورتجلسه‌ی انتخابات",
    subtitle: election.title,
    tables,
    signatures: [
      ...results.inspectors.map((name) => ({ name, role: "بازرس انتخابات" })),
      { name: "", role: "رئیس جلسه" },
      { name: "", role: "منشی جلسه" },
    ],
    printedAt: formatTehranDateTime(printedAt),
  };
}
