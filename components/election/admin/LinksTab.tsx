"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Copy,
  EyeOff,
  FileSpreadsheet,
  Link2Off,
  MessageCircle,
  RefreshCw,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import type { ElectionDetail, LinkRow } from "@/server/elections/queries";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { voterRecordHref } from "./ResultsTab";
import {
  LINK_FILTERS,
  LINK_STATUS_CLASS,
  LINK_STATUS_LABEL,
  LinkFilter,
  LinkStatus,
} from "@/lib/election/linkStatus";
import { useLinkVoters } from "@/tanstack/query/electionQuery";
import { useCopyLink, useWhatsappLink } from "@/tanstack/mutation/electionMutation";
import { normalizeForSearch, toPersianDigits } from "@/utils/formatNumber";
import { formatTehranDateTime } from "@/utils/localeDate";
import { cn } from "@/lib/utils";
import ReissueLinkDialog from "./ReissueLinkDialog";
import SmsExportDialog from "./SmsExportDialog";

const COUNTED: LinkStatus[] = ["NOT_SENT", "SENT", "OPENED", "VOTED", "ANNULLED"];
const COUNT_LABEL: Record<LinkStatus, string> = {
  NOT_SENT: "ارسال نشده",
  SENT: "ارسال شده، باز نشده",
  OPENED: "باز شده، رأی نداده",
  VOTED: "رأی داده",
  ANNULLED: "رأی باطل شده",
};

function matches(row: LinkRow, query: string): boolean {
  const q = normalizeForSearch(query.trim());
  if (!q) return true;
  return (
    normalizeForSearch(row.personName).includes(q) ||
    row.plaques.some((p) => String(p) === q)
  );
}

function sentText(row: LinkRow): string {
  if (row.channel === "IN_PERSON") return "حضوری";
  if (row.channel === "PROXY") return "وکالتی";
  if (!row.lastSentAt) {
    return row.sendCount ? `${toPersianDigits(row.sendCount)} بار پیش از لینک جدید` : "—";
  }
  return `${toPersianDigits(row.sendCount)} بار · ${formatTehranDateTime(row.lastSentAt)}`;
}

/** Shown when the browser refuses the clipboard or a new tab: the message
 *  (or the WhatsApp address) to copy or open by hand. The reveal is already
 *  logged. */
function Fallback({
  fallback,
  onClose,
}: {
  fallback: { title: string; text: string; url?: string };
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader className="text-start">
          <DialogTitle>{fallback.title}</DialogTitle>
          <DialogDescription>
            مرورگر اجازه‌ی {fallback.url ? "باز کردن برگه‌ی تازه" : "کپی خودکار"} را نداد.{" "}
            {fallback.url ? "روی پیوند زیر بزنید." : "متن را انتخاب و کپی کنید (Ctrl+C)."}
          </DialogDescription>
        </DialogHeader>
        {fallback.url ? (
          <a
            href={fallback.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={onClose}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-emerald-600 px-4 text-sm font-medium text-white"
          >
            <MessageCircle className="h-4 w-4" /> باز کردن واتس‌اپ
          </a>
        ) : (
          <Textarea
            readOnly
            rows={7}
            value={fallback.text}
            onFocus={(e) => e.currentTarget.select()}
            autoFocus
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** ELEC-05: one row per voter, never with their link. Copy, WhatsApp and a
 *  new link each go through a logged action. */
export default function LinksTab({ election }: { election: ElectionDetail }) {
  const draft = election.status === "DRAFT";
  const open = election.status === "OPEN";
  const { data, isLoading, isError, error, refetch } = useLinkVoters(election.id, !draft);
  const copy = useCopyLink();
  const whatsapp = useWhatsappLink();
  const [filter, setFilter] = useState<LinkFilter>("ALL");
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [reissuing, setReissuing] = useState<LinkRow | null>(null);
  const [exporting, setExporting] = useState(false);
  const [fallback, setFallback] = useState<{ title: string; text: string; url?: string } | null>(
    null
  );

  const rows = useMemo(() => (data?.success ? data.data ?? [] : []), [data]);
  const counts = useMemo(() => {
    const result = Object.fromEntries(COUNTED.map((s) => [s, 0])) as Record<LinkStatus, number>;
    for (const row of rows) result[row.status] += 1;
    return result;
  }, [rows]);
  const shown = useMemo(
    () =>
      rows.filter((row) => (filter === "ALL" || row.status === filter) && matches(row, query)),
    [rows, filter, query]
  );

  if (draft) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-12 text-center">
        <Link2Off className="h-10 w-10 text-muted-foreground" />
        <p className="font-medium">هنوز لینکی ساخته نشده است</p>
        <p className="max-w-md text-sm text-muted-foreground">
          لینک‌های شخصی هنگام «شروع انتخابات» ساخته می‌شوند. می‌توانید پیش از زمان شروع رأی‌گیری
          انتخابات را شروع کنید تا لینک‌ها زودتر فرستاده شوند.
        </p>
      </div>
    );
  }
  if (isLoading) return <LoadingComponent inline />;
  if (isError || !data?.success) {
    return (
      <ErrorComponent inline error={(error as Error) ?? null} retry={refetch} message={data?.message} />
    );
  }

  const onCopy = async (row: LinkRow) => {
    setBusy(row.id);
    try {
      const response = await copy.mutateAsync({ voterId: row.id });
      if (!response.success || !response.data) return; // the hook showed why
      try {
        await navigator.clipboard.writeText(response.data.text);
        toast.success(response.data.message);
      } catch {
        setFallback({ title: `پیام ${row.personName}`, text: response.data.text });
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const onWhatsapp = async (row: LinkRow) => {
    // Opened now, during the click, so the browser does not block it as a
    // popup; it gets its address once the server answers.
    const tab = window.open("", "_blank");
    setBusy(row.id);
    try {
      const response = await whatsapp.mutateAsync({ voterId: row.id });
      if (!response.success || !response.data?.url) {
        tab?.close();
        return;
      }
      if (tab) {
        tab.opener = null;
        tab.location.href = response.data.url;
      } else {
        setFallback({ title: `واتس‌اپ ${row.personName}`, text: "", url: response.data.url });
      }
    } catch (e) {
      tab?.close();
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {COUNTED.map((status) => {
          const selectable = status !== "ANNULLED";
          return (
            <button
              key={status}
              type="button"
              disabled={!selectable}
              onClick={() => selectable && setFilter(filter === status ? "ALL" : (status as LinkFilter))}
              className={cn(
                "rounded-lg border bg-card p-3 text-start",
                selectable && "hover:bg-accent",
                filter === status && "border-primary bg-accent",
                status === "ANNULLED" && "border-red-200 bg-red-50"
              )}
            >
              <p className={cn("text-xs text-muted-foreground", status === "ANNULLED" && "text-red-700")}>
                {COUNT_LABEL[status]}
              </p>
              <p className={cn("text-xl font-semibold", status === "ANNULLED" && "text-red-700")}>
                {toPersianDigits(counts[status])}
              </p>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="نام یا پلاک"
            className="ps-9"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {LINK_FILTERS.map(({ key, label }) => (
            <Button
              key={key}
              size="sm"
              variant={filter === key ? "default" : "outline"}
              onClick={() => setFilter(key)}
            >
              {label}
            </Button>
          ))}
        </div>
        <span className="flex-1" />
        {open && (
          <Button variant="outline" onClick={() => setExporting(true)}>
            <FileSpreadsheet className="me-1 h-4 w-4" /> خروجی برای پیامک (sms.ir)
          </Button>
        )}
      </div>

      {shown.length === 0 ? (
        <EmptyState />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>مالک</TableHead>
              <TableHead>پلاک‌ها</TableHead>
              <TableHead className="text-center">موبایل</TableHead>
              <TableHead className="text-center">وضعیت</TableHead>
              <TableHead className="text-center">ارسال</TableHead>
              {open && <TableHead className="text-center">عملیات</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((row) => {
              const disabled = !row.canSend || busy !== null;
              return (
                <TableRow key={row.id}>
                  <TableCell className="font-medium">
                    <Link
                      href={voterRecordHref(election.id, row.id)}
                      className="hover:text-primary hover:underline"
                    >
                      {row.personName}
                    </Link>
                  </TableCell>
                  <TableCell>{plaqueList(row.plaques)}</TableCell>
                  <TableCell className="whitespace-nowrap text-center">
                    {row.phone ? (
                      <span dir="ltr">{toPersianDigits(row.phone)}</span>
                    ) : null}
                    {!row.mobile && (
                      <span className="ms-1 rounded bg-red-100 px-1.5 text-xs text-red-700">
                        {row.phone ? "نامعتبر" : "بدون موبایل"}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-center">
                    <span
                      className={cn(
                        "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                        LINK_STATUS_CLASS[row.status]
                      )}
                    >
                      {LINK_STATUS_LABEL[row.status]}
                    </span>
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-center text-xs text-muted-foreground">
                    {sentText(row)}
                  </TableCell>
                  {open && (
                    <TableCell>
                      <div className="flex flex-wrap justify-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={disabled}
                          onClick={() => onCopy(row)}
                        >
                          <Copy className="me-1 h-3.5 w-3.5" /> کپی پیام
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-emerald-300 text-emerald-700 hover:bg-emerald-50"
                          disabled={disabled || !row.mobile}
                          onClick={() => onWhatsapp(row)}
                        >
                          <MessageCircle className="me-1 h-3.5 w-3.5" /> واتس‌اپ
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={disabled}
                          onClick={() => setReissuing(row)}
                        >
                          <RefreshCw className="me-1 h-3.5 w-3.5" /> لینک جدید
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
      <p className="flex items-center gap-1 text-xs text-muted-foreground">
        <EyeOff className="h-3.5 w-3.5" /> لینک هیچ‌وقت در جدول نمایش داده نمی‌شود؛ فقط با کلیک ساخته
        می‌شود و هر کپی، واتس‌اپ و خروجی با نام شما در گزارش رویدادها ثبت می‌شود.
      </p>

      {reissuing && <ReissueLinkDialog voter={reissuing} onClose={() => setReissuing(null)} />}
      {exporting && (
        <SmsExportDialog election={election} rows={rows} onClose={() => setExporting(false)} />
      )}
      {fallback && <Fallback fallback={fallback} onClose={() => setFallback(null)} />}
    </div>
  );
}
