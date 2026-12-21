"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowRight,
  Ban,
  CalendarClock,
  ChartColumn,
  Layers,
  Megaphone,
  Play,
  ScrollText,
  Send,
  Settings,
  ShieldCheck,
  Square,
  UserRoundCheck,
  Users,
} from "lucide-react";
import { Page, PageBody, PageHeader, PageTitle } from "@/components/layout/Page";
import { Button } from "@/components/ui/button";
import LoadingComponent from "@/components/LoadingComponent";
import ErrorComponent from "@/components/ErrorComponent";
import ElectionStatusBadge from "@/components/election/ElectionStatusBadge";
import SettingsTab from "@/components/election/admin/SettingsTab";
import RacesTab from "@/components/election/admin/RacesTab";
import CandidatesTab from "@/components/election/admin/CandidatesTab";
import InspectorsTab from "@/components/election/admin/InspectorsTab";
import VotersTab from "@/components/election/admin/VotersTab";
import LinksTab from "@/components/election/admin/LinksTab";
import ResultsTab from "@/components/election/admin/ResultsTab";
import LogTab from "@/components/election/admin/LogTab";
import CancelElectionDialog from "@/components/election/admin/CancelElectionDialog";
import CloseElectionDialog from "@/components/election/admin/CloseElectionDialog";
import { useCanWrite } from "@/components/auth/WriteAccess";
import { useElection } from "@/tanstack/query/electionQuery";
import { formatTehranDateTime } from "@/utils/localeDate";
import { labels } from "@/utils/label";
import { cn } from "@/lib/utils";

const TABS = [
  { key: "settings", label: "تنظیمات", icon: Settings },
  { key: "races", label: "بخش‌ها", icon: Layers },
  { key: "candidates", label: "نامزدها", icon: UserRoundCheck },
  { key: "inspectors", label: "بازرسان", icon: ShieldCheck },
  { key: "voters", label: "رأی‌دهندگان", icon: Users },
  { key: "links", label: "ارسال لینک‌ها", icon: Send },
  { key: "results", label: "نتایج", icon: ChartColumn },
  { key: "log", label: "گزارش رویدادها", icon: ScrollText },
] as const;

type Tab = (typeof TABS)[number]["key"];

export default function ElectionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, isLoading, isError, error, refetch } = useElection(id);
  const [tab, setTab] = useState<Tab>("settings");
  const [cancelling, setCancelling] = useState(false);
  const [closing, setClosing] = useState(false);
  // MANAGER reaches this page only once the results are published, to read.
  const canWrite = useCanWrite();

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
  const election = data.data;
  const cancellable = ["DRAFT", "OPEN", "CLOSED"].includes(election.status);
  // The server checks the time too; this only greys the button out early.
  const votingOver = new Date(election.closesAt).getTime() <= Date.now();

  return (
    <Page>
      <PageHeader className="space-y-3">
        <Link
          href="/admin/elections"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowRight className="h-4 w-4" /> لیست انتخابات
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <PageTitle>{election.title}</PageTitle>
              <ElectionStatusBadge status={election.status} />
            </div>
            <p className="flex items-center gap-1 text-sm text-muted-foreground">
              <CalendarClock className="h-4 w-4" />
              {formatTehranDateTime(election.opensAt)} تا {formatTehranDateTime(election.closesAt)}
            </p>
          </div>
          {canWrite && (
            <div className="flex flex-wrap gap-2">
              {election.status === "CLOSED" && tab !== "results" && (
                <Button onClick={() => setTab("results")}>
                  <Megaphone className="me-1 h-4 w-4" /> بررسی و انتشار نتایج
                </Button>
              )}
              {election.status === "DRAFT" && tab !== "voters" && (
                <Button onClick={() => setTab("voters")}>
                  <Play className="me-1 h-4 w-4" /> بررسی فهرست و شروع
                </Button>
              )}
              {election.status === "OPEN" && (
                <Button
                  onClick={() => setClosing(true)}
                  disabled={!votingOver}
                  title={
                    votingOver
                      ? undefined
                      : `از ${formatTehranDateTime(election.closesAt)} فعال می‌شود`
                  }
                >
                  <Square className="me-1 h-4 w-4" /> بستن و شمارش
                </Button>
              )}
              {cancellable && (
                <Button variant="outline" className="text-destructive" onClick={() => setCancelling(true)}>
                  <Ban className="me-1 h-4 w-4" /> لغو انتخابات
                </Button>
              )}
            </div>
          )}
        </div>
        <div className="flex gap-1 overflow-x-auto rounded-lg bg-muted p-1 no-scrollbar" role="tablist">
          {TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-sm",
                tab === key
                  ? "bg-background font-semibold text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>
      </PageHeader>
      <PageBody role="tabpanel">
        {tab === "settings" && <SettingsTab election={election} />}
        {tab === "races" && <RacesTab election={election} />}
        {tab === "candidates" && <CandidatesTab election={election} />}
        {tab === "inspectors" && <InspectorsTab election={election} />}
        {tab === "voters" && (
          <VotersTab election={election} onShowInspectors={() => setTab("inspectors")} />
        )}
        {tab === "links" && <LinksTab election={election} />}
        {tab === "results" && <ResultsTab election={election} />}
        {tab === "log" && <LogTab election={election} />}
      </PageBody>
      {closing && (
        <CloseElectionDialog
          electionId={election.id}
          onClose={() => setClosing(false)}
          onClosed={() => {
            setClosing(false);
            setTab("results");
          }}
        />
      )}
      {cancelling && (
        <CancelElectionDialog electionId={election.id} onClose={() => setCancelling(false)} />
      )}
    </Page>
  );
}
