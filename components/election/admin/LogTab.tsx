"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Globe,
  IdCard,
  Search,
  ShieldAlert,
  Smartphone,
  Timer,
} from "lucide-react";
import type { ElectionDetail, LogRow } from "@/server/elections/queries";
import type { FlaggedVoter, SuspiciousReport } from "@/server/elections/suspicious";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import EmptyState from "@/components/EmptyState";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import { logEventClass, logEventLabel } from "@/lib/election/logEvents";
import { plaqueList } from "@/lib/election/plaques";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useElectionLog } from "@/tanstack/query/electionQuery";
import { useViewSuspiciousReport } from "@/tanstack/mutation/electionMutation";
import { formatNumber, toPersianDigits } from "@/utils/formatNumber";
import { formatTehranDateTime } from "@/utils/localeDate";
import { labels } from "@/utils/label";
import { cn } from "@/lib/utils";
import { useCanWrite } from "@/components/auth/WriteAccess";
import VoterRecordLink, { voterRecordHref } from "./VoterRecordLink";

const ALL = "ALL";

const regionNames =
  typeof Intl !== "undefined" && "DisplayNames" in Intl
    ? new Intl.DisplayNames(["fa"], { type: "region" })
    : null;

export function countryName(code: string | null): string {
  if (!code) return "";
  try {
    return regionNames?.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

export function place(row: Pick<LogRow, "city" | "country">): string {
  if (!row.city && !row.country) return "";
  if (row.country && row.country.toUpperCase() !== "IR") {
    return [row.city, countryName(row.country)].filter(Boolean).join("، ");
  }
  return row.city ?? countryName(row.country);
}

function LogTable({ electionId, rows }: { electionId: string; rows: LogRow[] }) {
  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="border-b bg-muted/40 text-muted-foreground">
          <tr>
            <th className="h-12 px-4 text-start font-medium">زمان</th>
            <th className="h-12 px-4 text-start font-medium">رویداد</th>
            <th className="h-12 px-4 text-start font-medium">انجام‌دهنده</th>
            <th className="h-12 px-4 text-start font-medium">رأی‌دهنده</th>
            <th className="h-12 px-4 text-start font-medium">IP</th>
            <th className="h-12 px-4 text-start font-medium">دستگاه</th>
            <th className="h-12 px-4 text-start font-medium">شهر</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b last:border-0 align-top">
              <td className="whitespace-nowrap px-4 py-3">{formatTehranDateTime(row.at)}</td>
              <td className="px-4 py-3">
                <span
                  className={cn(
                    "whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold",
                    logEventClass(row.event)
                  )}
                >
                  {logEventLabel(row.event)}
                </span>
                {row.details && (
                  <span className="ms-2 text-xs text-muted-foreground">{row.details}</span>
                )}
              </td>
              <td className="px-4 py-3">
                {row.actorName ?? (row.actorId ? "—" : row.voterId ? "خود رأی‌دهنده" : "—")}
                {row.actorIsInspector && (
                  <span className="ms-1 text-xs text-muted-foreground">(بازرس)</span>
                )}
              </td>
              <td className="px-4 py-3">
                {row.voterId ? (
                  <VoterRecordLink electionId={electionId} voterId={row.voterId}>
                    {row.voterName ?? "—"}
                  </VoterRecordLink>
                ) : (
                  "—"
                )}
                {row.voterPlaques.length > 0 && (
                  <span className="ms-1 text-xs text-muted-foreground">
                    ({plaqueList(row.voterPlaques)})
                  </span>
                )}
              </td>
              <td className="px-4 py-3">
                <span dir="ltr" className="text-xs">
                  {row.ip ?? ""}
                </span>
              </td>
              <td className="px-4 py-3 text-xs" title={row.userAgent ?? undefined}>
                <span dir="ltr">{row.device ?? ""}</span>
              </td>
              <td className="px-4 py-3 text-xs">{place(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ElectionLog({ election }: { election: ElectionDetail }) {
  const [event, setEvent] = useState(ALL);
  const [actorId, setActorId] = useState(ALL);
  const [voter, setVoter] = useState("");
  const [page, setPage] = useState(1);
  const debouncedVoter = useDebouncedValue(voter.trim());
  const { data, isLoading, isError, error, refetch, isFetching } = useElectionLog({
    electionId: election.id,
    event: event === ALL ? undefined : event,
    actorId: actorId === ALL ? undefined : actorId,
    voter: debouncedVoter || undefined,
    page,
  });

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
  const log = data.data;
  const pages = Math.max(1, Math.ceil(log.total / log.pageSize));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={event}
          onValueChange={(value) => {
            setEvent(value);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>همه‌ی رویدادها</SelectItem>
            {log.events.map((e) => (
              <SelectItem key={e.event} value={e.event}>
                {logEventLabel(e.event)} ({toPersianDigits(e.count)})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={actorId}
          onValueChange={(value) => {
            setActorId(value);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>همه‌ی انجام‌دهندگان</SelectItem>
            {log.actors.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.name} {a.inspector ? "(بازرس)" : "(مدیر)"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="ps-9"
            placeholder="رأی‌دهنده (نام یا پلاک)"
            value={voter}
            onChange={(e) => {
              setVoter(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <span className="text-sm text-muted-foreground">
          {formatNumber(log.total)} رویداد{isFetching && " · …"}
        </span>
      </div>
      {log.rows.length === 0 ? (
        <EmptyState message="رویدادی با این فیلترها نیست." />
      ) : (
        <LogTable electionId={election.id} rows={log.rows} />
      )}
      {pages > 1 && (
        <div className="flex items-center justify-center gap-2 text-sm">
          <Button
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
          >
            <ChevronRight className="h-4 w-4" /> جدیدتر
          </Button>
          <span>
            صفحه‌ی {toPersianDigits(page)} از {toPersianDigits(pages)}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={page >= pages}
            onClick={() => setPage((p) => p + 1)}
          >
            قدیمی‌تر <ChevronLeft className="h-4 w-4" />
          </Button>
        </div>
      )}
    </div>
  );
}

//------------------------------------------------------------------------------
// The suspicious-activity report

type VoterHref = (voterId: string) => string;

function VoterLink({
  voterHref,
  voter,
  bold,
}: {
  voterHref: VoterHref;
  voter: FlaggedVoter | undefined;
  bold?: boolean;
}) {
  if (!voter) return <span>—</span>;
  return (
    <span>
      <Link
        href={voterHref(voter.id)}
        className={cn("underline", bold && "font-semibold")}
      >
        {voter.personName}
      </Link>{" "}
      <span className="text-muted-foreground">({plaqueList(voter.plaques)})</span>
      {voter.annulled && (
        <span className="ms-1 rounded bg-red-100 px-1 text-[11px] text-red-700">باطل شد</span>
      )}
    </span>
  );
}

function Card({
  icon: Icon,
  title,
  sub,
  children,
  empty,
}: {
  icon: typeof Timer;
  title: string;
  sub: string;
  children: React.ReactNode[];
  empty: string;
}) {
  return (
    <div className="rounded-lg border">
      <div className="border-b p-3">
        <p className="flex items-center gap-2 font-semibold">
          <Icon className="h-4 w-4 text-amber-600" /> {title}
        </p>
        <p className="text-xs text-muted-foreground">{sub}</p>
      </div>
      <div className="divide-y text-sm">
        {children.length ? (
          children.map((child, i) => (
            <div key={i} className="p-3">
              {child}
            </div>
          ))
        ) : (
          <p className="p-3 text-muted-foreground">{empty}</p>
        )}
      </div>
    </div>
  );
}

const time = (date: Date) => formatTehranDateTime(date);

function Report({ voterHref, report }: { voterHref: VoterHref; report: SuspiciousReport }) {
  const v = (id: string) => report.voters[id];
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Card
        icon={Smartphone}
        title="چند رأی از یک IP و یک دستگاه در ۱۰ دقیقه"
        sub="IP به‌تنهایی کافی نیست؛ وای‌فای مجتمع برای همه یکی است."
        empty="موردی نیست."
      >
        {report.sameDevice.map((flag) => (
          <div key={`${flag.ip}-${flag.from}`} className="space-y-1">
            <p>
              <b>{toPersianDigits(flag.ballots)} رأی</b> ·{" "}
              <span dir="ltr" className="text-xs">
                {flag.ip}
              </span>{" "}
              ·{" "}
              <span dir="ltr" className="text-xs" title={flag.userAgent}>
                {flag.device ?? flag.userAgent.slice(0, 60)}
              </span>{" "}
              · {time(flag.from)} تا {time(flag.to)}
            </p>
            <p className="flex flex-wrap gap-x-2">
              {flag.voterIds.map((id) => (
                <VoterLink key={id} voterHref={voterHref} voter={v(id)} />
              ))}
            </p>
          </div>
        ))}
      </Card>
      <Card
        icon={Timer}
        title="رأی کمتر از ۵ دقیقه پس از کپی لینک توسط مدیر"
        sub="ممکن است مالک کنار مدیر بوده؛ ممکن هم هست نه."
        empty="موردی نیست."
      >
        {report.afterCopy.map((flag) => (
          <p key={`${flag.voterId}-${flag.castAt}`}>
            <VoterLink voterHref={voterHref} voter={v(flag.voterId)} bold /> ·{" "}
            {flag.via === "LINK_WHATSAPP" ? "واتس‌اپ" : "کپی"}: {flag.copiedBy ?? "—"}{" "}
            {time(flag.copiedAt)} · رأی: {time(flag.castAt)}{" "}
            <span className="rounded bg-amber-100 px-1.5 text-xs text-amber-800">
              {flag.minutes < 1 ? "کمتر از ۱ دقیقه" : `${toPersianDigits(flag.minutes)} دقیقه`}
            </span>
          </p>
        ))}
      </Card>
      <Card
        icon={IdCard}
        title="مرحله‌ی هویت بیش از یک بار، یا لینک جدید"
        sub="ثبت‌های قبلی، مهر و موم، در گزارش می‌ماند تا بازرس ببیند تغییر کرده یا نه."
        empty="موردی نیست."
      >
        {report.repeated.map((flag) => (
          <p key={flag.voterId}>
            <VoterLink voterHref={voterHref} voter={v(flag.voterId)} bold />
            {flag.identityTimes.length > 1 && (
              <>
                {" "}
                · مرحله‌ی هویت {toPersianDigits(flag.identityTimes.length)} بار (
                {flag.identityTimes.map(time).join("، ")})
              </>
            )}
            {flag.reissues.map((r, i) => (
              <span key={i}>
                {" "}
                · لینک جدید {time(r.at)}
                {r.by && ` توسط ${r.by}`}
                {r.reason && ` (${r.reason})`}
              </span>
            ))}{" "}
            · {v(flag.voterId)?.voted ? "رأی داد" : "رأی نداده"}
          </p>
        ))}
      </Card>
      <Card
        icon={Globe}
        title="رأی از خارج ایران"
        sub="فقط برای اطلاع: بسیاری از مالکان VPN دارند."
        empty="موردی نیست."
      >
        {report.abroad.length
          ? [
              <div key="abroad" className="space-y-1">
                <p>
                  <b>{toPersianDigits(report.abroad.length)} رأی</b>:{" "}
                  {report.abroadByCountry
                    .map((c) => `${countryName(c.country)} ${toPersianDigits(c.ballots)}`)
                    .join("، ")}
                </p>
                <p className="flex flex-wrap gap-x-2">
                  {report.abroad.map((flag) => (
                    <VoterLink key={flag.voterId} voterHref={voterHref} voter={v(flag.voterId)} />
                  ))}
                </p>
              </div>,
            ]
          : []}
      </Card>
    </div>
  );
}

/** The report with its «نمایش گزارش» button, for the admin's Log tab and the
 *  inspector's page; each side views it through its own action. */
export function SuspiciousActivity({
  election,
  side = "admin",
  voterHref = (voterId) => voterRecordHref(election.id, voterId),
}: {
  election: Pick<ElectionDetail, "id" | "status">;
  side?: "admin" | "inspector";
  voterHref?: VoterHref;
}) {
  const view = useViewSuspiciousReport(side);
  const report = view.data?.success ? view.data.data : undefined;

  return (
    <div className="space-y-3">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <ShieldAlert className="h-5 w-5 text-amber-600" /> گزارش فعالیت مشکوک
      </h2>
      {election.status === "DRAFT" ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
          این گزارش پس از شروع انتخابات فعال می‌شود و در طول رأی‌گیری هم در دسترس است تا تقلب
          به‌موقع دیده شود.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant={report ? "outline" : "default"}
              onClick={() => view.mutate(election.id)}
              disabled={view.isPending}
            >
              <Eye className="me-1 h-4 w-4" /> {report ? "تازه کردن گزارش" : "نمایش گزارش"}
            </Button>
            <p className="text-xs text-muted-foreground">
              هر بار مشاهده‌ی این گزارش با نام شما در گزارش رویدادها ثبت می‌شود. روی نام هر
              رأی‌دهنده بزنید تا پرونده‌اش باز شود.
            </p>
          </div>
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            این موارد <b>نشانه‌اند، نه حکم</b>. وای‌فای مشترک مجتمع، یک گوشی خانوادگی یا VPN هم
            همین الگوها را می‌سازند. پیش از هر نتیجه‌گیری با خود مالک صحبت کنید.
          </div>
          {report && <Report voterHref={voterHref} report={report} />}
        </>
      )}
    </div>
  );
}

/** ELEC-12: the election's whole log, and the suspicious-activity report
 *  (ADMIN-only; a MANAGER of a published election sees the log alone). */
export default function LogTab({ election }: { election: ElectionDetail }) {
  const canWrite = useCanWrite();
  return (
    <div className="space-y-8">
      <ElectionLog election={election} />
      {canWrite && <SuspiciousActivity election={election} />}
    </div>
  );
}
