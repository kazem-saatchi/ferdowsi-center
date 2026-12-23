"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { Ban, Undo2 } from "lucide-react";
import { Page, PageBody } from "@/components/layout/Page";
import { Button } from "@/components/ui/button";
import EmptyState from "@/components/EmptyState";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import VoterRecordView from "@/components/election/record/VoterRecordView";
import InspectorEvidence from "@/components/election/record/InspectorEvidence";
import { AnnulDialog, RestoreDialog } from "@/components/election/record/AnnulDialogs";
import type { InspectorKeyFile } from "@/lib/election/keyFile";
import type { OpenedEvidence } from "@/lib/election/inspectorOpen";
import { useInspectorVoterRecord } from "@/tanstack/query/electionQuery";
import { errorMSG } from "@/utils/messages";
import { labels } from "@/utils/label";

const inspectorVoterHref = (electionId: string, voterId: string) =>
  `/user/inspector/elections/${electionId}/voters/${voterId}`;

const RESTORE_BLOCKED = {
  STATUS: "پس از بستن انتخابات، لغو ابطال ممکن نیست.",
  NO_KEY_COPY: "برای کلید شما نسخه‌ای از پیوند برگه ثبت نشده است.",
} as const;

const ANNUL_UNTIL_CLOSE = "ابطال و لغو ابطال فقط تا بستن انتخابات ممکن است.";

/** ELEC-14: the voter record for an inspector of the election, with the
 *  evidence, annul and restore. The key file is read in this page and held
 *  in its memory only, shared by the evidence and the dialogs so it is asked
 *  for once; leaving the page forgets it. */
export default function InspectorVoterRecordPage() {
  const { id, voterId } = useParams<{ id: string; voterId: string }>();
  const { data, isLoading, isError, error, refetch } = useInspectorVoterRecord(id, voterId);
  const [keyFile, setKeyFile] = useState<InspectorKeyFile | null>(null);
  // Evidence opened on this page, so no annul reason can repeat its values.
  const [opened, setOpened] = useState<readonly OpenedEvidence[]>([]);
  const [annulling, setAnnulling] = useState<{ reason: string } | null>(null);
  const [restoring, setRestoring] = useState(false);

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
  const me = record.inspector;

  return (
    <Page>
      <PageBody>
        <VoterRecordView
          record={record}
          backHref={`/user/inspector/elections/${id}`}
          backLabel={`بازرسی · ${record.election.title}`}
          voterHref={(other) => inspectorVoterHref(id, other)}
          voteActions={
            me?.canAnnul ? (
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setAnnulling({ reason: "" })}
              >
                <Ban className="me-1 h-4 w-4" /> ابطال رأی
              </Button>
            ) : me?.canRestore ? (
              <Button size="sm" variant="outline" onClick={() => setRestoring(true)}>
                <Undo2 className="me-1 h-4 w-4" /> لغو ابطال
              </Button>
            ) : me?.restoreBlocked ? (
              <span className="max-w-48 text-xs text-muted-foreground">
                {RESTORE_BLOCKED[me.restoreBlocked]}
              </span>
            ) : record.vote && record.election.status !== "OPEN" ? (
              <span className="max-w-48 text-xs text-muted-foreground">{ANNUL_UNTIL_CLOSE}</span>
            ) : undefined
          }
          evidence={
            <InspectorEvidence
              record={record}
              keyFile={keyFile}
              onKey={setKeyFile}
              onOpened={setOpened}
              onAnnul={(reason) => setAnnulling({ reason })}
            />
          }
        />
      </PageBody>
      {annulling && me && (
        <AnnulDialog
          record={record}
          keyFile={keyFile}
          onKey={setKeyFile}
          defaultReason={annulling.reason}
          opened={opened}
          onClose={() => setAnnulling(null)}
        />
      )}
      {restoring && me && (
        <RestoreDialog
          record={record}
          keyFile={keyFile}
          onKey={setKeyFile}
          onClose={() => setRestoring(false)}
        />
      )}
    </Page>
  );
}
