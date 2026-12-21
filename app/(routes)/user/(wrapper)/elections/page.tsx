"use client";

import Link from "next/link";
import { ArrowLeft, Vote } from "lucide-react";
import { Page, PageBody, PageDescription, PageHeader, PageTitle } from "@/components/layout/Page";
import { Button } from "@/components/ui/button";
import EmptyState from "@/components/EmptyState";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import ElectionStatusBadge from "@/components/election/ElectionStatusBadge";
import { useOwnerElections } from "@/tanstack/query/electionQuery";
import { formatTehranDateTime } from "@/utils/localeDate";
import { labels } from "@/utils/label";

/** The elections of the center, for any signed-in person (ELEC-10): from
 *  opening on, never a draft. */
export default function OwnerElectionsPage() {
  const { data, isLoading, isError, error, refetch } = useOwnerElections();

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
      <PageHeader>
        <PageTitle>{labels.elections}</PageTitle>
        <PageDescription className="leading-7">
          انتخابات هیئت مدیره و بازرس مجتمع: نامزدها پیش از پایان رأی‌گیری، و نتایج پس از انتشار.
        </PageDescription>
      </PageHeader>
      <PageBody className="space-y-3">
        {elections.length === 0 ? (
          <EmptyState message="هنوز انتخاباتی برگزار نشده است." />
        ) : (
          elections.map((row) => (
            <div key={row.id} className="space-y-3 rounded-lg border p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-semibold leading-7">
                    <Vote className="h-4 w-4 shrink-0 text-primary" /> {row.title}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {formatTehranDateTime(row.opensAt)} تا {formatTehranDateTime(row.closesAt)}
                  </p>
                </div>
                <ElectionStatusBadge status={row.status} />
              </div>
              <Button asChild variant={row.status === "PUBLISHED" ? "default" : "outline"}>
                <Link href={`/user/elections/${row.id}`}>
                  {row.status === "PUBLISHED"
                    ? "مشاهده‌ی نتایج"
                    : row.status === "OPEN"
                      ? "مشاهده‌ی نامزدها"
                      : "مشاهده"}
                  <ArrowLeft className="ms-1 h-4 w-4" />
                </Link>
              </Button>
            </div>
          ))
        )}
      </PageBody>
    </Page>
  );
}
