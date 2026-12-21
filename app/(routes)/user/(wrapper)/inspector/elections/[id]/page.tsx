"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowRight, Clock } from "lucide-react";
import { Page, PageBody, PageHeader, PageTitle } from "@/components/layout/Page";
import EmptyState from "@/components/EmptyState";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import ElectionStatusBadge from "@/components/election/ElectionStatusBadge";
import KeySetup from "@/components/election/inspector/KeySetup";
import { useInspectorElection } from "@/tanstack/query/electionQuery";
import { formatTehranDateTime } from "@/utils/localeDate";
import { errorMSG } from "@/utils/messages";
import { labels } from "@/utils/label";
import { cn } from "@/lib/utils";

/** One election for its inspector. While DRAFT: the key setup (ELEC-04) and
 *  every inspector's key status. After opening: the voter list, referrals
 *  and the report come with ELEC-14 and ELEC-12. The action refuses anyone
 *  without an ElectionInspector row for this election. */
export default function InspectorElectionPage() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading, isError, error, refetch } = useInspectorElection(id);

  if (isLoading) return <LoadingComponent text={labels.loadingData} />;
  if (data && !data.success && data.message === errorMSG.notElectionInspector) {
    return <EmptyState message={data.message} />;
  }
  if (isError || !data?.success || !data.data) {
    return (
      <ErrorComponent
        error={(error as Error) ?? new Error(data?.message ?? labels.noDataFound)}
        retry={refetch}
        message={data?.message ?? labels.somethingWentWrong}
      />
    );
  }
  const election = data.data;
  const draft = election.status === "DRAFT";

  return (
    <Page>
      <PageHeader className="space-y-1">
        <Link
          href="/user/inspector"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary"
        >
          <ArrowRight className="h-4 w-4" /> بازرسی
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <PageTitle className="leading-8">{election.title}</PageTitle>
          <ElectionStatusBadge status={election.status} />
        </div>
        <p className="text-sm text-muted-foreground">
          {formatTehranDateTime(election.opensAt)} تا {formatTehranDateTime(election.closesAt)}
        </p>
      </PageHeader>
      <PageBody className="space-y-4">
        {draft ? (
          <>
            <KeySetup election={election} />
            <div className="space-y-2 rounded-lg border p-4 text-sm">
              <p className="font-semibold">بازرسان این انتخابات</p>
              <ul className="divide-y">
                {election.inspectors.map((inspector) => (
                  <li
                    key={inspector.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <span>
                      {inspector.personName}
                      {inspector.isMe ? " (شما)" : ""}
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-xs font-semibold",
                        inspector.keySetAt
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      )}
                    >
                      {inspector.keySetAt ? "کلید ساخته شده" : "هنوز کلید نساخته"}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                مدیر تا وقتی همه‌ی بازرسان کلید نساخته‌اند نمی‌تواند انتخابات را شروع کند.
              </p>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-12 text-center text-muted-foreground">
            <Clock className="h-8 w-8" />
            <p className="font-semibold">به‌زودی</p>
            <p className="max-w-md text-sm">
              فهرست رأی‌دهندگان، ارجاع‌های مدیران و گزارش فعالیت مشکوک در این صفحه نمایش داده
              می‌شود. فایل کلید خود را نگه دارید؛ برای باز کردن شواهد هویت و ابطال رأی لازم است.
            </p>
          </div>
        )}
      </PageBody>
    </Page>
  );
}
