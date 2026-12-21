"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { Page, PageBody } from "@/components/layout/Page";
import EmptyState from "@/components/EmptyState";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import VoterRecordView from "@/components/election/record/VoterRecordView";
import InspectorEvidence from "@/components/election/record/InspectorEvidence";
import type { InspectorKeyFile } from "@/lib/election/keyFile";
import { useInspectorVoterRecord } from "@/tanstack/query/electionQuery";
import { errorMSG } from "@/utils/messages";
import { labels } from "@/utils/label";

const inspectorVoterHref = (electionId: string, voterId: string) =>
  `/user/inspector/elections/${electionId}/voters/${voterId}`;

/** ELEC-14: the voter record for an inspector of the election, with the
 *  evidence. The key file is read in this page and held in its memory only;
 *  leaving the page forgets it. */
export default function InspectorVoterRecordPage() {
  const { id, voterId } = useParams<{ id: string; voterId: string }>();
  const { data, isLoading, isError, error, refetch } = useInspectorVoterRecord(id, voterId);
  const [keyFile, setKeyFile] = useState<InspectorKeyFile | null>(null);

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
          evidence={
            <InspectorEvidence record={record} keyFile={keyFile} onKey={setKeyFile} />
          }
        />
      </PageBody>
    </Page>
  );
}
