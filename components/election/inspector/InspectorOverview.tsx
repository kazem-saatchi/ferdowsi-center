"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Flag, Search, ShieldAlert, Users } from "lucide-react";
import type { InspectorElectionView } from "@/server/elections/queries";
import type { InspectorVoterRow } from "@/server/elections/voterRecord";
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
import { SuspiciousActivity } from "@/components/election/admin/LogTab";
import { CHANNEL_LABEL } from "@/lib/election/labels";
import { LINK_STATUS_CLASS, LINK_STATUS_LABEL, LinkStatus } from "@/lib/election/linkStatus";
import { plaqueList } from "@/lib/election/plaques";
import { useInspectorVoters } from "@/tanstack/query/electionQuery";
import { formatNumber, normalizeForSearch } from "@/utils/formatNumber";
import { formatTehranDateTime } from "@/utils/localeDate";
import { labels } from "@/utils/label";
import { cn } from "@/lib/utils";

const FILTERS: { key: "ALL" | LinkStatus; label: string }[] = [
  { key: "ALL", label: "همه‌ی وضعیت‌ها" },
  { key: "NOT_SENT", label: "ارسال نشده" },
  { key: "SENT", label: "ارسال شده" },
  { key: "OPENED", label: "باز شده" },
  { key: "VOTED", label: "رأی داده" },
  { key: "ANNULLED", label: "رأی باطل شده" },
];

const href = (electionId: string, voterId: string) =>
  `/user/inspector/elections/${electionId}/voters/${voterId}`;

function VoterRow({ electionId, row }: { electionId: string; row: InspectorVoterRow }) {
  const sub = [
    // A revote that was used clears the annulment from the row, so an
    // annulled row with a revote allowed is still waiting for it.
    row.annulled && row.revoteAllowed ? "رأی باطل شد · رأی مجدد مجاز" : null,
    row.channel && row.channel !== "ONLINE"
      ? `${CHANNEL_LABEL[row.channel]} در دفتر${row.proxyName ? ` · نماینده: ${row.proxyName}` : ""}`
      : null,
  ].filter(Boolean);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2.5">
      <div className="min-w-0">
        <Link href={href(electionId, row.id)} className="font-medium hover:text-primary hover:underline">
          {row.personName}
        </Link>{" "}
        <span className="text-xs text-muted-foreground">(واحد {plaqueList(row.plaques)})</span>
        {sub.length > 0 && <p className="text-xs text-muted-foreground">{sub.join(" · ")}</p>}
      </div>
      <div className="flex items-center gap-1.5">
        {row.referral && (
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">
            ارجاع
          </span>
        )}
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-xs font-semibold",
            row.annulled && !row.revoteAllowed ? LINK_STATUS_CLASS.ANNULLED : LINK_STATUS_CLASS[row.status]
          )}
        >
          {LINK_STATUS_LABEL[row.status]}
        </span>
      </div>
    </li>
  );
}

function Voters({ electionId, rows }: { electionId: string; rows: InspectorVoterRow[] }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("ALL");
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const word = normalizeForSearch(query).trim();
    return rows.filter((row) => {
      if (filter === "ANNULLED" ? !row.annulled : filter !== "ALL" && row.status !== filter) {
        return false;
      }
      if (!word) return true;
      return (
        normalizeForSearch(row.personName).includes(word) ||
        row.plaques.some((p) => String(p) === word)
      );
    });
  }, [rows, filter, query]);
  const referred = rows.filter((r) => r.referral);

  return (
    <div className="space-y-4">
      {referred.length > 0 && (
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
          <p className="flex items-center gap-2 font-semibold text-amber-900">
            <Flag className="h-4 w-4" /> ارجاع‌شده از مدیران
          </p>
          <ul className="divide-y divide-amber-200">
            {referred.map((row) => (
              <li key={row.id} className="space-y-1 py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link href={href(electionId, row.id)} className="font-medium underline">
                    {row.personName} (واحد {plaqueList(row.plaques)})
                  </Link>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-xs font-semibold",
                      LINK_STATUS_CLASS[row.status]
                    )}
                  >
                    {LINK_STATUS_LABEL[row.status]}
                  </span>
                </div>
                <p className="text-xs text-amber-900">
                  {row.referral!.byName ?? "—"} · {formatTehranDateTime(row.referral!.at)}
                  {row.referral!.note && ` · «${row.referral!.note}»`}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={filter} onValueChange={(v) => setFilter(v as typeof filter)}>
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {FILTERS.map((f) => (
              <SelectItem key={f.key} value={f.key}>
                {f.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="ps-9"
            placeholder="نام یا پلاک"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <span className="text-xs text-muted-foreground">
          {formatNumber(shown.length)} از {formatNumber(rows.length)} · هر بار باز کردن پرونده با نام
          شما ثبت می‌شود.
        </span>
      </div>
      {shown.length === 0 ? (
        <EmptyState message="رأی‌دهنده‌ای با این فیلترها نیست." />
      ) : (
        <ul className="divide-y rounded-lg border px-3">
          {shown.map((row) => (
            <VoterRow key={row.id} electionId={electionId} row={row} />
          ))}
        </ul>
      )}
    </div>
  );
}

/** ELEC-14: the inspector's page once the election has opened: counts, the
 *  admins' referrals on top, every voter with their status, and the
 *  suspicious-activity report (each view logged with the inspector's name).
 *  Never results: those stay hidden until closing, for inspectors too. */
export default function InspectorOverview({ election }: { election: InspectorElectionView }) {
  const voters = useInspectorVoters(election.id, true);
  const [tab, setTab] = useState<"voters" | "report">("voters");

  if (voters.isLoading) return <LoadingComponent text={labels.loadingData} />;
  if (voters.isError || !voters.data?.success || !voters.data.data) {
    return (
      <ErrorComponent
        error={(voters.error as Error) ?? new Error(voters.data?.message ?? labels.noDataFound)}
        retry={voters.refetch}
        message={voters.data?.message ?? labels.somethingWentWrong}
      />
    );
  }
  const { rows, totals } = voters.data.data;
  const stats = [
    { label: "رأی‌دهندگان", value: totals.voters },
    { label: "رأی داده", value: totals.voted },
    { label: "رأی باطل شده", value: totals.annulled },
    { label: "ارجاع از مدیران", value: totals.referred },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-lg border p-3">
            <p className="text-xs text-muted-foreground">{s.label}</p>
            <p className="text-lg font-semibold">{formatNumber(s.value)}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        نتیجه‌ها تا پایان رأی‌گیری برای بازرسان هم پنهان است. کلید شما فقط پیوند رأی‌دهنده و برگه را
        باز می‌کند، نه انتخاب‌ها را.
      </p>
      <p className="text-xs text-muted-foreground">
        ابطال رأی و لغو ابطال فقط تا بستن انتخابات ممکن است؛ پس از آن جمع آرای هر نامزد دیده می‌شود
        و هر تغییری رأی همان مالک را آشکار می‌کرد. باز کردن و بررسی شواهد هویت پس از بستن هم ممکن
        است.
      </p>
      <div className="flex gap-1 rounded-lg bg-muted p-1" role="tablist">
        {(
          [
            { key: "voters", label: "رأی‌دهندگان", icon: Users },
            { key: "report", label: "گزارش فعالیت مشکوک", icon: ShieldAlert },
          ] as const
        ).map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm",
              tab === key
                ? "bg-background font-semibold shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>
      {tab === "voters" ? (
        <Voters electionId={election.id} rows={rows} />
      ) : (
        <SuspiciousActivity
          election={election}
          side="inspector"
          voterHref={(voterId) => href(election.id, voterId)}
        />
      )}
    </div>
  );
}
