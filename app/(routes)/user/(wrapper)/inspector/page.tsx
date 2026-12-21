"use client";

import Link from "next/link";
import { ArrowLeft, KeyRound } from "lucide-react";
import {
  Page,
  PageBody,
  PageDescription,
  PageHeader,
  PageTitle,
} from "@/components/layout/Page";
import { Button } from "@/components/ui/button";
import EmptyState from "@/components/EmptyState";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import ElectionStatusBadge from "@/components/election/ElectionStatusBadge";
import { useMyInspections } from "@/tanstack/query/electionQuery";
import { formatTehranDateTime } from "@/utils/localeDate";
import { labels } from "@/utils/label";
import { cn } from "@/lib/utils";

/** The elections the signed-in person inspects (ELEC-14, ELEC-04). Any role:
 *  inspectors are often plain owners. Everyone else sees an empty list. */
export default function InspectorPage() {
  const { data, isLoading, isError, error, refetch } = useMyInspections();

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
  const inspections = data.data ?? [];

  return (
    <Page>
      <PageHeader>
        <PageTitle>بازرسی</PageTitle>
        <PageDescription className="leading-7">
          انتخاباتی که شما بازرس آن هستید. فقط بازرس می‌تواند شواهد هویت رأی‌دهندگان را ببیند و رأی
          تقلبی را باطل کند؛ هر دو با فایل کلید خود شما.
        </PageDescription>
      </PageHeader>
      <PageBody className="space-y-3">
        {inspections.length === 0 ? (
          <EmptyState message="شما بازرس هیچ انتخاباتی نیستید." />
        ) : (
          inspections.map((row) => {
            const draft = row.status === "DRAFT";
            const active = row.status !== "CANCELLED";
            const readOnly = row.status === "PUBLISHED";
            return (
              <div key={row.electionId} className="space-y-3 rounded-lg border p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold leading-7">{row.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatTehranDateTime(row.opensAt)} تا {formatTehranDateTime(row.closesAt)} ·
                      بازرسان: {["شما", ...row.others].join("، ")}
                    </p>
                  </div>
                  <ElectionStatusBadge status={row.status} />
                </div>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    row.keySetAt ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800"
                  )}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {row.keySetAt
                    ? `کلید ساخته شده در ${formatTehranDateTime(row.keySetAt)}`
                    : "کلید شما هنوز ساخته نشده"}
                </span>
                {active && (
                  <div>
                    <Button asChild className="w-full sm:w-auto">
                      <Link href={`/user/inspector/elections/${row.electionId}`}>
                        {draft ? (row.keySetAt ? "کلید" : "ساخت کلید") : readOnly ? "مشاهده" : "ورود"}
                        <ArrowLeft className="ms-1 h-4 w-4" />
                      </Link>
                    </Button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </PageBody>
    </Page>
  );
}
