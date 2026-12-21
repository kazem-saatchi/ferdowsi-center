"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, Plus, Search, Vote } from "lucide-react";
import type { ElectionStatus } from "@prisma/client";
import { Page, PageBody, PageDescription, PageHeader, PageTitle } from "@/components/layout/Page";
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
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import EmptyState from "@/components/EmptyState";
import ElectionStatusBadge from "@/components/election/ElectionStatusBadge";
import NewElectionDialog from "@/components/election/admin/NewElectionDialog";
import { useElections } from "@/tanstack/query/electionQuery";
import { formatJalaliDate } from "@/utils/localeDate";
import { normalizeForSearch, toPersianDigits } from "@/utils/formatNumber";
import { labels } from "@/utils/label";
import { cn } from "@/lib/utils";

type Filter = "all" | "draft" | "running" | "done";

const FILTERS: { value: Filter; label: string; statuses?: ElectionStatus[] }[] = [
  { value: "all", label: "همه" },
  { value: "draft", label: "پیش‌نویس", statuses: ["DRAFT"] },
  { value: "running", label: "در جریان", statuses: ["OPEN"] },
  { value: "done", label: "پایان‌یافته", statuses: ["CLOSED", "PUBLISHED", "CANCELLED"] },
];

export default function ElectionsPage() {
  const { data, isLoading, isError, error, refetch } = useElections();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [creating, setCreating] = useState(false);

  const rows = useMemo(() => {
    const statuses = FILTERS.find((f) => f.value === filter)?.statuses;
    const q = normalizeForSearch(query.trim());
    return (data?.data ?? []).filter(
      (row) =>
        (!statuses || statuses.includes(row.status)) &&
        (!q || normalizeForSearch(row.title).includes(q))
    );
  }, [data, filter, query]);

  if (isLoading) return <LoadingComponent text={labels.loadingData} />;
  if (isError || !data?.success) {
    return (
      <ErrorComponent
        error={(error as Error) ?? new Error(data?.message ?? labels.noDataFound)}
        retry={refetch}
        message={data?.message ?? labels.somethingWentWrong}
      />
    );
  }

  const elections = data.data ?? [];

  return (
    <Page>
      <PageHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
        <div className="space-y-1.5">
          <PageTitle>لیست انتخابات</PageTitle>
          <PageDescription>
            انتخابات هیئت مدیره و بازرس مالکان. نتایج هر انتخابات تا پایان رأی‌گیری برای هیچ‌کس،
            حتی مدیران، نمایش داده نمی‌شود.
          </PageDescription>
        </div>
        <Button onClick={() => setCreating(true)}>
          <Plus className="me-1 h-4 w-4" /> انتخابات جدید
        </Button>
      </PageHeader>
      <PageBody className="space-y-4">
        {elections.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed py-12 text-center">
            <Vote className="h-10 w-10 text-muted-foreground" />
            <p className="font-semibold">هنوز انتخاباتی ساخته نشده است</p>
            <p className="max-w-md text-sm text-muted-foreground">
              یک انتخابات بسازید، بخش‌ها (هیئت مدیره، بازرس) و نامزدها را اضافه کنید، سپس فهرست
              رأی‌دهندگان را بررسی و انتخابات را شروع کنید.
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="جست‌وجو در عنوان"
                  className="ps-9"
                />
              </div>
              <div className="inline-flex rounded-md border p-0.5" role="group">
                {FILTERS.map((f) => (
                  <button
                    key={f.value}
                    type="button"
                    onClick={() => setFilter(f.value)}
                    aria-pressed={filter === f.value}
                    className={cn(
                      "rounded px-3 py-1 text-sm",
                      filter === f.value ? "bg-primary text-primary-foreground" : "hover:bg-accent"
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            {rows.length === 0 ? (
              <EmptyState />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>عنوان</TableHead>
                    <TableHead className="text-center">وضعیت</TableHead>
                    <TableHead className="hidden text-center md:table-cell">بازه‌ی رأی‌گیری</TableHead>
                    <TableHead className="hidden text-center lg:table-cell">بخش‌ها</TableHead>
                    <TableHead className="hidden text-center md:table-cell">مشارکت</TableHead>
                    <TableHead className="text-center">{labels.rowActions}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={row.id}>
                      <TableCell className="font-medium">
                        <Link href={`/admin/elections/${row.id}`} className="hover:underline">
                          {row.title}
                        </Link>
                      </TableCell>
                      <TableCell className="text-center">
                        <ElectionStatusBadge status={row.status} />
                      </TableCell>
                      <TableCell className="hidden text-center md:table-cell">
                        {formatJalaliDate(row.opensAt)} تا {formatJalaliDate(row.closesAt)}
                      </TableCell>
                      <TableCell className="hidden text-center lg:table-cell">
                        {row.races.length
                          ? row.races
                              .map((r) => `${r.title} (${toPersianDigits(r.seats)})`)
                              .join(" · ")
                          : "—"}
                      </TableCell>
                      <TableCell className="hidden text-center md:table-cell">
                        {row.status === "CANCELLED"
                          ? `لغو: ${row.cancelReason || "—"}`
                          : row.voters > 0
                            ? `${toPersianDigits(row.voted)} از ${toPersianDigits(row.voters)} نفر`
                            : "—"}
                      </TableCell>
                      <TableCell className="text-center">
                        <Link
                          href={`/admin/elections/${row.id}`}
                          className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                        >
                          مشاهده <ChevronLeft className="h-4 w-4" />
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
            <p className="text-xs text-muted-foreground">
              مشارکت پیش از پایان رأی‌گیری فقط تعداد رأی‌دهندگان است، نه نتیجه.
            </p>
          </>
        )}
      </PageBody>
      <NewElectionDialog open={creating} onOpenChange={setCreating} />
    </Page>
  );
}
