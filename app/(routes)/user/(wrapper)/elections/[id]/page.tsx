"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowRight, Ban, CalendarClock, Hourglass, Megaphone, ShieldCheck } from "lucide-react";
import { Page, PageBody, PageHeader, PageTitle } from "@/components/layout/Page";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import ElectionStatusBadge from "@/components/election/ElectionStatusBadge";
import CandidateCard from "@/components/election/CandidateCard";
import ReceiptCheck from "@/components/election/owner/ReceiptCheck";
import {
  OwnerParticipation,
  OwnerRaceResults,
  OwnerTurnout,
} from "@/components/election/owner/OwnerResults";
import { useOwnerElection } from "@/tanstack/query/electionQuery";
import { formatTehranDate, formatTehranDateTime } from "@/utils/localeDate";
import { toPersianDigits } from "@/utils/formatNumber";
import { labels } from "@/utils/label";

/** An election in the owner portal (ELEC-10), for any signed-in person:
 *  - open: the candidates and the voting period (Tehran time);
 *  - closed: results come after publishing;
 *  - published: results per race, turnout, who took part, the receipt check;
 *  - cancelled: the reason.
 *  Never the time or channel of anyone's vote, and never a receipt code
 *  together with choices. */
export default function OwnerElectionPage() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading, isError, error, refetch } = useOwnerElection(id);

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
  const view = data.data;
  const { election } = view;
  const votingOver = new Date(election.closesAt).getTime() <= Date.now();

  return (
    <Page>
      <PageHeader className="space-y-3">
        <Link
          href="/user/elections"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowRight className="h-4 w-4" /> انتخابات
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <PageTitle>{election.title}</PageTitle>
          <ElectionStatusBadge status={election.status} />
        </div>
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <CalendarClock className="h-4 w-4" />
            {formatTehranDateTime(election.opensAt)} تا {formatTehranDateTime(election.closesAt)}{" "}
            (به وقت تهران)
          </span>
          {election.publishedAt && (
            <span className="inline-flex items-center gap-1">
              <Megaphone className="h-4 w-4" /> منتشر شده: {formatTehranDate(election.publishedAt)}
            </span>
          )}
        </p>
        {election.adminLink && (
          <Link
            href={`/admin/elections/${election.id}`}
            className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            <ShieldCheck className="h-4 w-4" /> جزئیات در پنل مدیریت
          </Link>
        )}
      </PageHeader>
      <PageBody className="space-y-4">
        {election.description && (
          <p className="whitespace-pre-line rounded-lg border bg-accent/50 p-4 text-sm leading-7">
            {election.description}
          </p>
        )}

        {view.phase === "CANDIDATES" && (
          <>
            <p className="rounded-lg border bg-card p-4 text-sm leading-7">
              {votingOver
                ? "زمان رأی‌گیری به پایان رسیده است. نتایج پس از شمارش و انتشار در همین صفحه نمایش داده می‌شود."
                : "رأی‌گیری با لینک شخصی انجام می‌شود که برای هر مالک فرستاده شده است. رأی مخفی است: آنچه انتخاب می‌کنید بدون نام ذخیره می‌شود. اگر لینک به دستتان نرسیده، با دفتر مجتمع تماس بگیرید."}
            </p>
            {view.races.map((race) => (
              <section key={race.id} className="space-y-3">
                <h2 className="text-lg font-semibold">
                  نامزدهای {race.title}{" "}
                  <span className="text-sm font-normal text-muted-foreground">
                    · {toPersianDigits(race.seats)} کرسی
                    {race.alternates > 0 && ` + ${toPersianDigits(race.alternates)} علی‌البدل`} ·
                    حداکثر {toPersianDigits(race.maxChoices)} انتخاب
                  </span>
                </h2>
                {race.candidates.length === 0 ? (
                  <p className="text-sm text-muted-foreground">نامزدی ثبت نشده است.</p>
                ) : (
                  <div className="grid gap-2 md:grid-cols-2">
                    {race.candidates.map((c) => (
                      <CandidateCard key={c.id} candidate={c} />
                    ))}
                  </div>
                )}
              </section>
            ))}
          </>
        )}

        {view.phase === "AWAITING" && (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-12 text-center">
            <Hourglass className="h-10 w-10 text-muted-foreground" />
            <p className="font-medium">نتایج پس از انتشار نمایش داده می‌شود</p>
            <p className="max-w-md text-sm text-muted-foreground">
              رأی‌گیری بسته شده و آرا شمرده شده است. پس از انتشار، نتایج هر بخش، مشارکت، فهرست
              شرکت‌کنندگان و بررسی کد رهگیری در همین صفحه می‌آید.
            </p>
          </div>
        )}

        {view.phase === "CANCELLED" && (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-red-200 bg-red-50 p-8 text-center text-red-800">
            <Ban className="h-10 w-10" />
            <p className="font-medium">این انتخابات لغو شده است</p>
            {view.reason && <p className="text-sm leading-7">دلیل: {view.reason}</p>}
          </div>
        )}

        {view.phase === "PUBLISHED" && (
          <>
            <OwnerTurnout election={election} results={view.results} />
            <OwnerRaceResults election={election} results={view.results} />
            <ReceiptCheck electionId={election.id} />
            <OwnerParticipation people={view.participation} />
          </>
        )}
      </PageBody>
    </Page>
  );
}
