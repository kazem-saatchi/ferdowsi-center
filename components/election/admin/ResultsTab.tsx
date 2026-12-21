"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Ban,
  Building,
  Check,
  CircleCheck,
  CircleX,
  FilePenLine,
  FileSpreadsheet,
  FileText,
  Info,
  ListChecks,
  Megaphone,
  LockKeyhole,
  Smartphone,
  TriangleAlert,
  X,
} from "lucide-react";
import type { VoteWeighting } from "@prisma/client";
import type { ElectionDetail } from "@/server/elections/queries";
import type {
  CandidateResult,
  CrossCheck,
  ElectionResults,
  RaceResult,
  TieFlag,
} from "@/server/elections/results";
import { Button } from "@/components/ui/button";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import { WEIGHTING_LABEL } from "@/lib/election/labels";
import { plaqueList } from "@/lib/election/plaques";
import { buildMinutes } from "@/lib/election/minutes";
import { participationRows } from "@/lib/election/participation";
import getParticipation from "@/app/api/actions/election/getParticipation";
import { useElectionResults, useVoterRoll } from "@/tanstack/query/electionQuery";
import { formatNumber, toPersianDigits } from "@/utils/formatNumber";
import { formatTehranDateTime } from "@/utils/localeDate";
import { labels } from "@/utils/label";
import { cn } from "@/lib/utils";
import { useCanWrite } from "@/components/auth/WriteAccess";
import { formatWeight } from "./SettingsTab";
import PublishResultsDialog from "./PublishResultsDialog";

export function percentText(share: number): string {
  return `${toPersianDigits((share * 100).toFixed(1))}٪`;
}

export const voterRecordHref = (electionId: string, voterId: string) =>
  `/admin/elections/${electionId}/voters/${voterId}`;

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

function OutcomeBadge({ candidate }: { candidate: CandidateResult }) {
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

function RaceCard({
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
                  className={cn("border-b last:border-0", c.ties.length && "bg-amber-50")}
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

function CheckRow({ ok, title, detail }: { ok: boolean; title: string; detail: string }) {
  return (
    <li className={cn("flex items-start gap-2 p-2.5", !ok && "bg-red-50 text-red-800")}>
      {ok ? (
        <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
      ) : (
        <CircleX className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
      )}
      <span className="flex-1">{title}</span>
      <span className={cn("text-xs", ok ? "text-muted-foreground" : "font-semibold")}>{detail}</span>
    </li>
  );
}

const pair = (a: number, b: number, sign = "=") =>
  `${toPersianDigits(a)} ${sign} ${toPersianDigits(b)}`;

function CrossChecks({ results }: { results: ElectionResults }) {
  const { checks } = results;
  const failed = checks.filter((c) => !c.ok).length;
  const ballotsVoters = checks.find((c) => c.kind === "BALLOTS_VOTERS")!;
  const candidates = checks.filter((c) => c.kind === "CANDIDATE_CHOICES");
  const badCandidates = candidates.filter((c) => !c.ok);
  const raceChecks = checks.filter((c) => c.kind === "RACE_BALLOTS");
  const blankOf = (check: CrossCheck) =>
    results.races.find((r) => r.raceId === check.raceId)?.blank.ballots ?? 0;
  const withChoiceOf = (check: CrossCheck) =>
    results.races.find((r) => r.raceId === check.raceId)?.ballotsWithChoice ?? 0;

  return (
    <div className="space-y-3 rounded-lg border p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 font-semibold">
          <ListChecks className="h-4 w-4 text-primary" /> بررسی درستی شمارش
        </p>
        {failed === 0 ? (
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
            همه درست
          </span>
        ) : (
          <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">
            {toPersianDigits(failed)} ناهمخوانی
          </span>
        )}
      </div>
      <ul className="divide-y rounded-md border">
        <CheckRow
          ok={ballotsVoters.ok}
          title="تعداد برگه‌ها = رأی‌دهندگانی که رأی داده‌اند (بدون باطل‌شده‌ها)"
          detail={pair(ballotsVoters.actual, ballotsVoters.expected)}
        />
        <CheckRow
          ok={badCandidates.length === 0}
          title="هر نامزد: شمار برگه در جدول شمارش = ردیف‌های انتخاب در برگه‌ها"
          detail={
            badCandidates.length === 0
              ? `${toPersianDigits(candidates.length)} نامزد، همه برابر`
              : badCandidates
                  .map(
                    (c) =>
                      `${c.label}: جدول ${toPersianDigits(c.expected)}، برگه‌ها ${toPersianDigits(
                        c.actual
                      )}`
                  )
                  .join(" · ")
          }
        />
        {raceChecks.map((check) => (
          <CheckRow
            key={check.raceId}
            ok={check.ok}
            title={`${check.label}: برگه‌ی سفید + برگه‌ی با انتخاب = همه‌ی برگه‌ها`}
            detail={`${toPersianDigits(blankOf(check))} + ${toPersianDigits(
              withChoiceOf(check)
            )} ${check.ok ? "=" : "≠"} ${toPersianDigits(check.expected)}`}
          />
        ))}
      </ul>
      {results.annulments.length > 0 && (
        <p className="flex items-start gap-2 text-red-800">
          <Ban className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            باطل شده: <b>{toPersianDigits(results.ballots.annulled)} برگه</b> (
            {results.annulments.map((a, i) => (
              <span key={a.voterId}>
                {i > 0 && "، "}
                <Link
                  href={voterRecordHref(results.election.id, a.voterId)}
                  className="underline"
                >
                  {a.personName}
                </Link>
              </span>
            ))}
            ). وزنشان از جدول شمارش کم شده و برگه‌هایشان از همه‌ی شمارش‌ها و بررسی‌های بالا کنار
            گذاشته شده است.
          </span>
        </p>
      )}
      <p className="flex items-start gap-2 text-muted-foreground">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        مجموع‌های وزنی فقط از جدول شمارش می‌آیند. برگه‌ها وزن ندارند (تا وزن، رأی‌دهنده را لو
        ندهد)، پس وزن را نمی‌توان از روی برگه‌ها دوباره حساب کرد؛ تعداد برگه‌ها را می‌توان، و همین
        بالا بررسی شده است.
      </p>
    </div>
  );
}

function Turnout({ results }: { results: ElectionResults }) {
  const { turnout, election, ballots } = results;
  const w = election.weighting;
  const weightShare = turnout.totalWeight > 0 ? turnout.votedWeight / turnout.totalWeight : 0;
  const voterShare = turnout.voters > 0 ? turnout.votedVoters / turnout.voters : 0;
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <div className="rounded-lg border bg-card p-4 lg:col-span-2">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <p className="font-semibold">
            مشارکت در برابر حد نصاب{" "}
            <span className="ms-1 rounded-full bg-muted px-2 py-0.5 text-xs font-normal">
              وزن‌دهی: {WEIGHTING_LABEL[w]}
            </span>
          </p>
          {turnout.quorumMet ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
              <Check className="h-3.5 w-3.5" /> حد نصاب حاصل شد
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">
              <X className="h-3.5 w-3.5" /> حد نصاب حاصل نشد
            </span>
          )}
        </div>
        <div className="space-y-4 text-sm">
          <div>
            <div className="mb-1 flex justify-between gap-2">
              <span>وزن رأی‌های شمرده‌شده</span>
              <span>
                <b>{formatWeight(turnout.votedWeight, w)}</b> از {formatWeight(turnout.totalWeight, w)} ·{" "}
                {percentText(weightShare)}
              </span>
            </div>
            <div className="relative h-3 rounded-full bg-muted">
              <div
                className="h-3 rounded-full bg-primary"
                style={{ width: `${Math.min(weightShare, 1) * 100}%` }}
              />
              <div
                className="absolute -top-1 h-5 border-s-2 border-dashed border-foreground"
                style={{ insetInlineStart: `${turnout.quorumPercent}%` }}
              />
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              حد نصاب {toPersianDigits(turnout.quorumPercent)}٪: {formatWeight(turnout.quorumWeight, w)}
            </p>
          </div>
          <div>
            <div className="mb-1 flex justify-between gap-2">
              <span>رأی‌دهندگان</span>
              <span>
                <b>{formatNumber(turnout.votedVoters)}</b> از {formatNumber(turnout.voters)} نفر ·{" "}
                {percentText(voterShare)}
              </span>
            </div>
            <div className="h-3 rounded-full bg-muted">
              <div
                className="h-3 rounded-full bg-sky-300"
                style={{ width: `${Math.min(voterShare, 1) * 100}%` }}
              />
            </div>
          </div>
        </div>
      </div>
      <div className="rounded-lg border bg-card p-4 text-sm">
        <p className="mb-3 font-semibold">روش رأی</p>
        <ul className="space-y-2">
          {(
            [
              ["ONLINE", "آنلاین", Smartphone],
              ["IN_PERSON", "حضوری", Building],
              ["PROXY", "وکالتی", FilePenLine],
            ] as const
          ).map(([key, label, Icon]) => (
            <li key={key} className="flex justify-between">
              <span className="flex items-center gap-2">
                <Icon className="h-4 w-4 text-primary" /> {label}
              </span>
              <span>
                {toPersianDigits(turnout.byChannel[key].voters)} نفر ·{" "}
                {formatWeight(turnout.byChannel[key].weight, w)}
              </span>
            </li>
          ))}
          <li className="flex justify-between border-t pt-2 text-muted-foreground">
            <span>برگه‌ی تمام‌سفید</span>
            <span>{toPersianDigits(ballots.allBlank)} برگه</span>
          </li>
          <li className={cn("flex justify-between", ballots.annulled ? "text-red-700" : "text-muted-foreground")}>
            <span>رأی باطل شده (شمرده نشد)</span>
            <span>{toPersianDigits(ballots.annulled)} برگه</span>
          </li>
        </ul>
      </div>
    </div>
  );
}

/** A file name without the characters Windows refuses. */
const fileSafe = (text: string) => text.replace(/[\\/:*?"<>|]+/g, " ").trim();

/** ELEC-11: the minutes PDF and the participation Excel, both made in the
 *  browser. jsPDF, ExcelJS and the font load only when asked for. */
function Downloads({ results }: { results: ElectionResults }) {
  const [busy, setBusy] = useState<"pdf" | "excel" | null>(null);
  const title = fileSafe(results.election.title);

  const minutes = async () => {
    setBusy("pdf");
    try {
      const { downloadMinutesPdf } = await import("@/utils/electionMinutesPdf");
      downloadMinutesPdf(buildMinutes(results, new Date()), `صورتجلسه ${title}`);
    } catch (error) {
      toast.error((error as Error).message || labels.somethingWentWrong);
    } finally {
      setBusy(null);
    }
  };

  const participation = async () => {
    setBusy("excel");
    try {
      const response = await getParticipation(results.election.id);
      if (!response.success || !response.data) {
        toast.error(response.message);
        return;
      }
      const { downloadParticipationExcel } = await import("@/utils/electionParticipationExcel");
      await downloadParticipationExcel(
        "مشارکت در انتخابات",
        `${results.election.title} · بدون انتخاب‌ها`,
        participationRows(response.data),
        `مشارکت ${title}`
      );
    } catch (error) {
      toast.error((error as Error).message || labels.somethingWentWrong);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" onClick={minutes} disabled={busy !== null}>
        <FileText className="me-1 h-4 w-4" /> صورتجلسه (PDF)
      </Button>
      <Button variant="outline" onClick={participation} disabled={busy !== null}>
        <FileSpreadsheet className="me-1 h-4 w-4" /> اکسل مشارکت (بدون انتخاب‌ها)
      </Button>
    </div>
  );
}

/** ELEC-09: the count, once the election is closed. Hidden before, here and
 *  on the server. ELEC-10: «انتشار نتایج» once it is closed (ADMIN only). */
export default function ResultsTab({ election }: { election: ElectionDetail }) {
  const counted = election.status === "CLOSED" || election.status === "PUBLISHED";
  const canWrite = useCanWrite();
  const [publishing, setPublishing] = useState(false);
  const { data, isLoading, isError, error, refetch } = useElectionResults(election.id, counted);
  const roll = useVoterRoll(election.id);

  if (!counted) {
    const rows = roll.data?.success && roll.data.data?.frozen ? roll.data.data.rows : null;
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-12 text-center">
        <LockKeyhole className="h-10 w-10 text-muted-foreground" />
        {election.status === "CANCELLED" ? (
          <p className="font-medium">این انتخابات لغو شده است و آرای آن شمرده نمی‌شود.</p>
        ) : (
          <>
            <p className="font-medium">نتایج تا پایان رأی‌گیری پنهان است، حتی برای مدیران</p>
            <p className="max-w-md text-sm text-muted-foreground">
              پس از {formatTehranDateTime(election.closesAt)} دکمه‌ی «بستن و شمارش» فعال می‌شود.
              سرور هم تا وقتی وضعیت «در جریان» است شمارش را رد می‌کند.
            </p>
            {election.status === "OPEN" && rows && (
              <p className="text-sm">
                تا این لحظه <b>{formatNumber(rows.filter((r) => r.voted).length)}</b> از{" "}
                {formatNumber(rows.length)} نفر رأی داده‌اند.
              </p>
            )}
          </>
        )}
      </div>
    );
  }

  if (isLoading) return <LoadingComponent text={labels.loadingData} />;
  if (isError || !data?.success || !data.data) {
    return (
      <ErrorComponent
        error={(error as Error) ?? new Error(data?.message ?? labels.noDataFound)}
        retry={refetch}
        message={data?.message ?? labels.somethingWentWrong}
      />
    );
  }
  const results = data.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5 text-sm text-muted-foreground">
          {results.election.closedAt && (
            <p>
              بسته شد: {formatTehranDateTime(results.election.closedAt)}
              {results.election.closedByName && ` توسط ${results.election.closedByName}`}
            </p>
          )}
          {results.election.publishedAt ? (
            <p className="flex items-center gap-1 text-foreground">
              <Megaphone className="h-4 w-4 text-primary" /> منتشر شد:{" "}
              {formatTehranDateTime(results.election.publishedAt)}
            </p>
          ) : (
            <p>هنوز منتشر نشده است؛ مالکان و هیئت مدیره نتایج را نمی‌بینند.</p>
          )}
        </div>
        {canWrite && results.election.status === "CLOSED" && (
          <Button onClick={() => setPublishing(true)}>
            <Megaphone className="me-1 h-4 w-4" /> انتشار نتایج
          </Button>
        )}
      </div>
      <Turnout results={results} />
      <CrossChecks results={results} />
      {results.races.map((race) => (
        <RaceCard
          key={race.raceId}
          race={race}
          weighting={results.election.weighting}
          totalBallots={results.ballots.counted}
        />
      ))}
      <Downloads results={results} />
      {publishing && (
        <PublishResultsDialog results={results} onClose={() => setPublishing(false)} />
      )}
    </div>
  );
}
