"use client";

import { TriangleAlert } from "lucide-react";
import type { VoteWeighting } from "@prisma/client";
import type { CandidateResult, RaceResult, TieFlag } from "@/server/elections/results";
import { WEIGHTING_LABEL } from "@/lib/election/labels";
import { plaqueList } from "@/lib/election/plaques";
import { formatWeight, percentText } from "@/lib/election/weight";
import { toPersianDigits } from "@/utils/formatNumber";
import { cn } from "@/lib/utils";

const TIE_TEXT: Record<TieFlag["boundary"], string> = {
  SEAT: "آخرین کرسی",
  ALTERNATE: "آخرین جایگاه علی‌البدل",
};

/** "۲ جایگاه میان ۳ نامزد" */
function tieSentence(tie: TieFlag, weighting: VoteWeighting): string {
  return `تساوی در ${TIE_TEXT[tie.boundary]}: ${tie.names.join("، ")} هر کدام ${formatWeight(
    tie.weight,
    weighting
  )}؛ ${toPersianDigits(tie.places)} جایگاه میان ${toPersianDigits(tie.names.length)} نفر.`;
}

export function OutcomeBadge({ candidate }: { candidate: CandidateResult }) {
  switch (candidate.outcome) {
    case "ELECTED":
      return (
        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
          منتخب
        </span>
      );
    case "ALTERNATE":
      return (
        <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-800">
          علی‌البدل
        </span>
      );
    case "TIE":
      return (
        <span className="rounded-full bg-amber-200 px-2 py-0.5 text-xs font-semibold text-amber-900">
          تساوی ـ {candidate.ties.map((t) => TIE_TEXT[t]).join(" و ")}
        </span>
      );
    default:
      return <span className="text-xs text-muted-foreground">—</span>;
  }
}

/** One race of the count: candidates ranked by weight, elected, alternates
 *  and ties at a boundary marked, the blank ballots and the withdrawn
 *  candidates. Totals only, nothing of a single ballot. Shared by the admin
 *  Results tab (ELEC-09) and the owner portal once published (ELEC-10). */
export default function RaceResultCard({
  race,
  weighting,
  totalBallots,
}: {
  race: RaceResult;
  weighting: VoteWeighting;
  totalBallots: number;
}) {
  const top = Math.max(...race.ranked.map((c) => c.weight), 0);
  return (
    <div className="rounded-lg border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
        <h3 className="font-semibold">
          {race.title}{" "}
          <span className="text-sm font-normal text-muted-foreground">
            · {toPersianDigits(race.seats)} کرسی
            {race.alternates > 0 && ` + ${toPersianDigits(race.alternates)} علی‌البدل`} · رتبه بر
            اساس وزن ({WEIGHTING_LABEL[weighting]})
          </span>
        </h3>
        <span className="text-xs text-muted-foreground">
          {toPersianDigits(race.ballotsWithChoice)} برگه با انتخاب ·{" "}
          {toPersianDigits(race.blank.ballots)} سفید ({formatWeight(race.blank.weight, weighting)})
          · از {toPersianDigits(totalBallots)} برگه
        </span>
      </div>
      {race.ties.map((tie) => (
        <div
          key={tie.boundary}
          className="flex items-start gap-2 border-b bg-amber-50 p-3 text-sm text-amber-900"
        >
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            {tieSentence(tie, weighting)} نرم‌افزار این تساوی را حل نمی‌کند؛ جلسه تصمیم می‌گیرد و
            در صورتجلسه ثبت می‌شود.
          </span>
        </div>
      ))}
      {race.ranked.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">نامزدی در این بخش نمانده است.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <tbody>
              {race.ranked.map((c) => (
                <tr
                  key={c.candidateId}
                  className={cn("border-b last:border-0", c.ties.length && "bg-amber-500/10")}
                >
                  <td className="w-10 px-4 py-3 text-muted-foreground">{toPersianDigits(c.rank)}</td>
                  <td className="px-4 py-3">
                    <span className="font-medium">{c.personName}</span>
                    {c.isRepresentative && (
                      <span className="ms-1 text-xs text-muted-foreground">
                        (نماینده‌ی {c.ownerName}، واحد {plaqueList(c.plaques)})
                      </span>
                    )}
                  </td>
                  <td className="w-1/3 px-4 py-3">
                    <div className="h-2 rounded-full bg-muted">
                      <div
                        className={cn(
                          "h-2 rounded-full",
                          c.outcome === "ELECTED"
                            ? "bg-primary"
                            : c.outcome === "ALTERNATE"
                              ? "bg-sky-300"
                              : c.outcome === "TIE"
                                ? "bg-amber-400"
                                : "bg-muted-foreground/30"
                        )}
                        style={{ width: top > 0 ? `${(c.weight / top) * 100}%` : "0%" }}
                      />
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <b>{formatWeight(c.weight, weighting)}</b>{" "}
                    <span className="text-xs text-muted-foreground">
                      {percentText(c.share)} · {toPersianDigits(c.ballots)} برگه
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <OutcomeBadge candidate={c} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {race.withdrawn.length > 0 && (
        <p className="border-t p-3 text-xs text-muted-foreground">
          حذف از شمارش (انصراف):{" "}
          {race.withdrawn
            .map(
              (c) =>
                `${c.personName} (${formatWeight(c.weight, weighting)}، ${toPersianDigits(
                  c.ballots
                )} برگه پیش از انصراف)`
            )
            .join("، ")}
        </p>
      )}
    </div>
  );
}
