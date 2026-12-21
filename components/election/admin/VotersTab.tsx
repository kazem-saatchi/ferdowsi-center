"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Building, FilePenLine, Info, KeyRound, Lock, PhoneOff, Play, Search } from "lucide-react";
import type { ShopType } from "@prisma/client";
import type { ElectionDetail, RollRow } from "@/server/elections/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import EmptyState from "@/components/EmptyState";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import { plaqueList } from "@/lib/election/plaques";
import { WEIGHTING_LABEL } from "@/lib/election/labels";
import { useElectionInspectors, useVoterRoll } from "@/tanstack/query/electionQuery";
import { formatNumber, normalizeForSearch, toPersianDigits } from "@/utils/formatNumber";
import { formatTehranDateTime } from "@/utils/localeDate";
import { shopTypeLabel } from "@/utils/shopType";
import { cn } from "@/lib/utils";
import { formatWeight } from "./SettingsTab";
import { voterRecordHref } from "./ResultsTab";
import { KeyStatus } from "./InspectorsTab";
import OpenElectionDialog from "./OpenElectionDialog";
import OfficeVoteDialog, { OfficeChannel } from "./OfficeVoteDialog";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
    </div>
  );
}

const CHANNEL_CHIP = {
  ONLINE: ["آنلاین", "bg-emerald-100 text-emerald-800"],
  IN_PERSON: ["حضوری", "bg-sky-100 text-sky-800"],
  PROXY: ["وکالتی", "bg-violet-100 text-violet-800"],
} as const;

function VoteChip({ row }: { row: RollRow }) {
  if (row.annulled) {
    return (
      <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">
        رأی باطل شده
      </span>
    );
  }
  if (!row.voted) return <span className="text-xs text-muted-foreground">هنوز نه</span>;
  const [label, cls] = CHANNEL_CHIP[row.channel ?? "ONLINE"];
  return <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", cls)}>{label}</span>;
}

/** By name, by plaque (exact), or by at least three digits of the phone. */
function matches(row: RollRow, query: string): boolean {
  const q = normalizeForSearch(query.trim());
  if (!q) return true;
  const digits = q.replace(/\D/g, "");
  return (
    normalizeForSearch(row.personName).includes(q) ||
    row.plaques.some((p) => String(p) === q) ||
    (digits.length >= 3 &&
      !!row.phone &&
      normalizeForSearch(row.phone).replace(/\D/g, "").includes(digits))
  );
}

/** ELEC-04. While DRAFT: the live roll, the inspectors' keys and the open
 *  button. Once open: the frozen roll, with who has voted (never how). */
export default function VotersTab({
  election,
  onShowInspectors,
}: {
  election: ElectionDetail;
  onShowInspectors: () => void;
}) {
  const draft = election.status === "DRAFT";
  const roll = useVoterRoll(election.id);
  const inspectors = useElectionInspectors(election.id);
  const [query, setQuery] = useState("");
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [opening, setOpening] = useState(false);
  const [office, setOffice] = useState<{ row: RollRow; channel: OfficeChannel } | null>(null);
  // In-person and proxy votes are taken while the election takes votes; the
  // server checks again under its lock.
  const now = Date.now();
  const takingVotes =
    election.status === "OPEN" &&
    new Date(election.opensAt).getTime() <= now &&
    now < new Date(election.closesAt).getTime();

  const data = roll.data?.success ? roll.data.data : undefined;
  const rows = useMemo(
    () =>
      (data?.rows ?? []).filter(
        (row) => matches(row, query) && (!problemsOnly || !row.phoneOk)
      ),
    [data, query, problemsOnly]
  );

  if (roll.isLoading) return <LoadingComponent inline />;
  if (roll.isError || !data) {
    return (
      <ErrorComponent
        inline
        error={(roll.error as Error) ?? null}
        retry={roll.refetch}
        message={roll.data?.message}
      />
    );
  }

  const { totals, weighting } = data;
  const inspectorRows = inspectors.data?.success ? inspectors.data.data ?? [] : [];
  const keyed = inspectorRows.filter((i) => i.keySetAt).length;
  const blocking = data.checks?.blocking ?? [];
  const canOpen = draft && blocking.length === 0 && inspectors.isSuccess;
  const unitsSub = (Object.entries(totals.unitsByType) as [ShopType, number][])
    .map(([type, count]) => `${toPersianDigits(count)} ${shopTypeLabel(type)}`)
    .join(" · ");

  return (
    <div className="space-y-4">
      {draft ? (
        <div className="flex items-start gap-2 rounded-lg border bg-accent p-3 text-sm">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span>
            پیش‌نمایش زنده: مالکان واحدهای فعال <b>تجاری</b> و <b>اداری</b>، گروه‌بندی‌شده بر اساس
            مالک. پارکینگ، تابلو، انباری و کیوسک رأی ندارند. با «شروع انتخابات» این فهرست ثابت
            می‌شود و فروش واحد پس از آن تغییری در آن نمی‌دهد.
          </span>
        </div>
      ) : (
        <div className="flex items-start gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            فهرست
            {data.opened?.at ? ` در ${formatTehranDateTime(data.opened.at)}` : ""}
            {data.opened?.by ? ` توسط ${data.opened.by}` : ""} ثابت شد. تغییر مالک واحدها پس از این
            تاریخ روی فهرست اثری ندارد. وزن‌دهی: <b>{WEIGHTING_LABEL[weighting]}</b>.
            {data.opened?.inspectors.length
              ? ` بازرسان: ${data.opened.inspectors.join("، ")}.`
              : ""}
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="رأی‌دهندگان (مالکان)" value={formatNumber(totals.voters)} />
        <Stat label="واحدها" value={formatNumber(totals.units)} sub={unitsSub || undefined} />
        <Stat
          label={`مجموع وزن (${WEIGHTING_LABEL[weighting]})`}
          value={formatWeight(totals.totalWeight, weighting)}
        />
        <Stat
          label={`وزن لازم برای حد نصاب ${toPersianDigits(data.quorumPercent)}٪`}
          value={formatWeight(totals.quorumWeight, weighting)}
        />
      </div>

      {draft && totals.badPhones > 0 && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm">
          <p className="mb-2 flex items-center gap-2 font-semibold text-red-800">
            <PhoneOff className="h-4 w-4" /> {toPersianDigits(totals.badPhones)} مالک شماره‌ی
            موبایل معتبر ندارند
          </p>
          <p className="text-red-900/80">
            لینک این افراد را نمی‌توان با واتس‌اپ یا پیامک فرستاد. پیش از شروع، شماره را در صفحه‌ی
            شخص اصلاح کنید یا حضوری رأی بگیرید.
          </p>
        </div>
      )}

      {draft && (
        <div className="space-y-3 rounded-lg border p-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-semibold">
              <KeyRound className="h-4 w-4 text-primary" /> کلید بازرسان
              <span className="text-xs font-normal text-muted-foreground">· پیش از شروع لازم است</span>
            </h3>
            {inspectorRows.length > 0 && (
              <span
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                  keyed === inspectorRows.length
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                )}
              >
                {keyed === inspectorRows.length
                  ? "همه کلید دارند"
                  : `${toPersianDigits(keyed)} از ${toPersianDigits(inspectorRows.length)} کلید ساخته‌اند`}
              </span>
            )}
          </div>
          <p className="text-muted-foreground">
            هر بازرس در حساب خودش کلید می‌سازد و فقط نیمه‌ی عمومی آن به سرور می‌آید. هر رأی و شواهد
            هویتش برای تک‌تک بازرسان مهر و موم می‌شود؛ پس هیچ مدیری، و هیچ‌کس با دسترسی به پایگاه
            داده، نمی‌تواند بفهمد چه کسی به چه کسی رأی داده است.
          </p>
          {inspectors.isLoading ? (
            <LoadingComponent inline />
          ) : inspectorRows.length === 0 ? (
            <p className="rounded-md bg-amber-50 p-2 text-amber-900">هنوز بازرسی اضافه نشده است.</p>
          ) : (
            <ul className="divide-y rounded-md border">
              {inspectorRows.map((inspector) => (
                <li
                  key={inspector.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                >
                  <span>{inspector.personName}</span>
                  <KeyStatus keySetAt={inspector.keySetAt} />
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={onShowInspectors}
            className="text-xs font-medium text-primary hover:underline"
          >
            مدیریت بازرسان ←
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="نام، پلاک یا موبایل"
            className="ps-9"
          />
        </div>
        {totals.badPhones > 0 && (
          <Button
            variant={problemsOnly ? "default" : "outline"}
            size="sm"
            onClick={() => setProblemsOnly((v) => !v)}
          >
            فقط ردیف‌های بدون موبایل معتبر ({toPersianDigits(totals.badPhones)})
          </Button>
        )}
        <span className="flex-1" />
        {draft && (
          <>
            {blocking.length > 0 && (
              <span className="max-w-sm text-xs text-muted-foreground">{blocking[0]}</span>
            )}
            <Button disabled={!canOpen} onClick={() => setOpening(true)}>
              <Play className="me-1 h-4 w-4" /> شروع انتخابات
            </Button>
          </>
        )}
      </div>
      {draft && blocking.length > 1 && (
        <ul className="list-inside list-disc text-xs text-muted-foreground">
          {blocking.slice(1).map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}

      {rows.length === 0 ? (
        <EmptyState />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>مالک</TableHead>
              <TableHead>پلاک‌ها</TableHead>
              <TableHead className="text-center">واحد</TableHead>
              <TableHead className="text-center">متراژ کل</TableHead>
              <TableHead className="text-center">
                وزن <span className="font-normal">({WEIGHTING_LABEL[weighting]})</span>
              </TableHead>
              <TableHead className="text-center">موبایل</TableHead>
              {!draft && <TableHead className="text-center">رأی</TableHead>}
              {takingVotes && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id} className={cn(!row.phoneOk && draft && "bg-red-50")}>
                <TableCell className="font-medium">
                  {draft ? (
                    row.personName
                  ) : (
                    // Once open, the id is the voter's: their record (ELEC-14).
                    <Link
                      href={voterRecordHref(election.id, row.id)}
                      className="hover:text-primary hover:underline"
                    >
                      {row.personName}
                    </Link>
                  )}
                </TableCell>
                <TableCell>{plaqueList(row.plaques)}</TableCell>
                <TableCell className="text-center">{toPersianDigits(row.unitCount)}</TableCell>
                <TableCell className="whitespace-nowrap text-center">
                  {formatWeight(row.area, "BY_AREA")}
                </TableCell>
                <TableCell className="text-center font-semibold">
                  {formatWeight(row.weight, weighting)}
                </TableCell>
                <TableCell className="whitespace-nowrap text-center">
                  {row.phone && <span dir="ltr">{toPersianDigits(row.phone)}</span>}
                  {!row.phoneOk && (
                    <span className="ms-1 rounded bg-red-100 px-1.5 text-xs text-red-700">
                      {row.phone ? "نامعتبر" : "ندارد"}
                    </span>
                  )}
                </TableCell>
                {!draft && (
                  <TableCell className="text-center">
                    <VoteChip row={row} />
                  </TableCell>
                )}
                {takingVotes && (
                  <TableCell className="whitespace-nowrap text-end">
                    {row.canVote && (
                      <span className="inline-flex gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setOffice({ row, channel: "IN_PERSON" })}
                        >
                          <Building className="me-1 h-3.5 w-3.5" /> ثبت رأی حضوری
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setOffice({ row, channel: "PROXY" })}
                        >
                          <FilePenLine className="me-1 h-3.5 w-3.5" /> ثبت وکالت
                        </Button>
                      </span>
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <p className="text-xs text-muted-foreground">
        {toPersianDigits(rows.length)} از {toPersianDigits(data.rows.length)} ردیف
      </p>

      {office && (
        <OfficeVoteDialog
          electionId={election.id}
          voter={office.row}
          channel={office.channel}
          onClose={() => setOffice(null)}
        />
      )}

      {opening && (
        <OpenElectionDialog
          election={election}
          roll={data}
          inspectors={inspectorRows.map((i) => i.personName)}
          onClose={() => setOpening(false)}
        />
      )}
    </div>
  );
}
