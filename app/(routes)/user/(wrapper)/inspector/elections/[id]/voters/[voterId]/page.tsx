"use client";

import { useParams } from "next/navigation";
import { Page, PageBody } from "@/components/layout/Page";
import EmptyState from "@/components/EmptyState";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import VoterRecordView from "@/components/election/record/VoterRecordView";
import AdminEvidence from "@/components/election/record/AdminEvidence";
import { useInspectorVoterRecord } from "@/tanstack/query/electionQuery";
import { errorMSG } from "@/utils/messages";
import { labels } from "@/utils/label";

const inspectorVoterHref = (electionId: string, voterId: string) =>
  `/user/inspector/elections/${electionId}/voters/${voterId}`;

/** ELEC-14: the voter record for an inspector of the election. */
export default function InspectorVoterRecordPage() {
  const { id, voterId } = useParams<{ id: string; voterId: string }>();
  const { data, isLoading, isError, error, refetch } = useInspectorVoterRecord(id, voterId);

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
  const record = data.data;

  return (
    <Page>
      <PageBody>
        <VoterRecordView
          record={record}
          backHref={`/user/inspector/elections/${id}`}
          backLabel={`بازرسی · ${record.election.title}`}
          voterHref={(other) => inspectorVoterHref(id, other)}
          evidence={<AdminEvidence record={record} />}
        />
      </PageBody>
    </Page>
  );
}
