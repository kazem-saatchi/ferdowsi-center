"use client";

import Link from "next/link";
import { ArrowLeft, Megaphone, Newspaper } from "lucide-react";
import { Page, PageHeader, PageTitle, PageBody } from "@/components/layout/Page";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import { useElectionNews } from "@/tanstack/query/electionQuery";
import { formatTehranDate } from "@/utils/localeDate";
import { labels } from "@/utils/label";

/** The owner portal's news. The app has no news model yet, so the items are
 *  the published elections (ELEC-10): publishing an election's results is
 *  what posts its news item, with a link to the results. */
export default function NewsPage() {
  const { data, isLoading, isError, error, refetch } = useElectionNews();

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
  const items = data.data ?? [];

  return (
    <Page>
      <PageHeader>
        <PageTitle>{labels.newsTitle}</PageTitle>
      </PageHeader>
      <PageBody className="space-y-3">
        {items.length === 0 ? (
          <div className="text-center">
            <div className="mb-5 flex justify-center sm:mb-6">
              <div className="rounded-full bg-muted p-4">
                <Newspaper className="h-10 w-10 text-muted-foreground sm:h-12 sm:w-12" />
              </div>
            </div>
            <p className="text-base text-muted-foreground sm:text-lg">هنوز خبری منتشر نشده است.</p>
          </div>
        ) : (
          items.map((item) => (
            <article key={item.electionId} className="space-y-2 rounded-lg border p-4">
              <p className="flex items-center gap-2 font-semibold leading-7">
                <Megaphone className="h-4 w-4 shrink-0 text-primary" />
                نتایج «{item.title}» منتشر شد
              </p>
              <p className="text-xs text-muted-foreground">{formatTehranDate(item.publishedAt)}</p>
              <p className="text-sm leading-7 text-muted-foreground">
                نتایج هر بخش، مشارکت و فهرست شرکت‌کنندگان را ببینید. با کد رهگیری خود هم می‌توانید
                بررسی کنید که رأی‌تان شمرده شده است.
              </p>
              <Link
                href={`/user/elections/${item.electionId}`}
                className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
              >
                مشاهده‌ی نتایج <ArrowLeft className="h-4 w-4" />
              </Link>
            </article>
          ))
        )}
      </PageBody>
    </Page>
  );
}
