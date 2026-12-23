"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { Flag, Send } from "lucide-react";
import Link from "next/link";
import { Page, PageBody } from "@/components/layout/Page";
import { Button } from "@/components/ui/button";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import VoterRecordView from "@/components/election/record/VoterRecordView";
import AdminEvidence from "@/components/election/record/AdminEvidence";
import ReferDialog from "@/components/election/record/ReferDialog";
import { voterRecordHref } from "@/components/election/admin/VoterRecordLink";
import { useVoterRecord } from "@/tanstack/query/electionQuery";
import { labels } from "@/utils/label";

/** ELEC-14: the voter record for an admin. ADMIN only (the layout and the
 *  action both check); every view is logged. No evidence values and no annul:
 *  those are the inspectors'. */
export default function AdminVoterRecordPage() {
  const { id, voterId } = useParams<{ id: string; voterId: string }>();
  const { data, isLoading, isError, error, refetch } = useVoterRecord(id, voterId);
  const [referring, setReferring] = useState(false);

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
  const record = data.data;
  // Inspectors can annul only while the election is open (ANNUL_STATUSES).
  const canRefer = record.election.status === "OPEN";

  return (
    <Page>
      <PageBody>
        <VoterRecordView
          record={record}
          backHref={`/admin/elections/${id}`}
          backLabel={`${record.election.title} · رأی‌دهندگان`}
          voterHref={(other) => voterRecordHref(id, other)}
          personHref={
            record.owner.idOnFile
              ? `/admin/update-person/${encodeURIComponent(record.owner.idOnFile)}`
              : undefined
          }
          headerActions={
            <>
              {record.link.canSend && (
                <Button variant="outline" asChild>
                  <Link href={`/admin/elections/${id}`}>
                    <Send className="me-1 h-4 w-4" /> ارسال لینک
                  </Link>
                </Button>
              )}
              {canRefer && (
                <Button
                  variant={record.referral ? "outline" : "default"}
                  onClick={() => setReferring(true)}
                >
                  <Flag className="me-1 h-4 w-4" />
                  {record.referral ? "ارجاع دوباره" : "ارجاع به بازرس"}
                </Button>
              )}
            </>
          }
          evidence={<AdminEvidence record={record} />}
        />
      </PageBody>
      {referring && (
        <ReferDialog
          electionId={id}
          voterId={voterId}
          inspectors={record.inspectors}
          onClose={() => setReferring(false)}
        />
      )}
    </Page>
  );
}
