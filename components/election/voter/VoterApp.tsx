"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Ban,
  Building2,
  CalendarX,
  Clock,
  Info,
  Link2Off,
  Phone,
  ShieldAlert,
  Vote,
} from "lucide-react";
import type { PublicElection, VoterPageState } from "@/server/elections/voterPage";
import CandidateCard from "@/components/election/CandidateCard";
import { formatTehranDateTime } from "@/utils/localeDate";
import { toPersianDigits } from "@/utils/formatNumber";
import { errorMSG } from "@/utils/messages";
import Countdown from "./Countdown";
import IdentityStep from "./IdentityStep";
import BallotStep from "./BallotStep";

/** "۱۴۰۵/۱۰/۱۸" and "۱۹:۴۲", on the Tehran clock. */
export function tehranDateAndTime(iso: string): { date: string; time: string } {
  const [date, time] = formatTehranDateTime(iso).split(" ");
  return { date, time };
}

export function PrivacyNote() {
  return (
    <p className="flex items-start gap-2 rounded-md bg-muted/60 p-2.5 text-[11px] leading-5 text-muted-foreground">
      <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> زمان، دستگاه و نشانی IP شما هنگام ورود و ثبت
      رأی ثبت می‌شود. آنچه انتخاب می‌کنید جدا و بدون نام ذخیره می‌شود و هیچ‌کس، حتی مدیریت، نمی‌تواند
      آن را به شما ربط دهد.
    </p>
  );
}

function ContactOffice({ phone }: { phone: string | null }) {
  if (!phone) {
    return <p className="text-sm text-muted-foreground">برای پیگیری با دفتر مجتمع تماس بگیرید.</p>;
  }
  return (
    <a
      href={`tel:${phone.replace(/[^\d+]/g, "")}`}
      className="mt-2 inline-flex h-11 w-full items-center justify-center gap-2 rounded-md border text-sm font-medium"
    >
      <Phone className="h-4 w-4" /> تماس با دفتر: <span dir="ltr">{toPersianDigits(phone)}</span>
    </a>
  );
}

function Message({
  icon,
  tone = "muted",
  title,
  children,
}: {
  icon: React.ReactNode;
  tone?: "muted" | "red" | "green";
  title: string;
  children?: React.ReactNode;
}) {
  const ring = {
    muted: "bg-muted text-foreground",
    red: "bg-red-100 text-red-600",
    green: "bg-emerald-100 text-emerald-600",
  }[tone];
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <span className={`flex h-14 w-14 items-center justify-center rounded-full ${ring}`}>{icon}</span>
      <h1 className="text-lg font-semibold">{title}</h1>
      {children}
    </div>
  );
}

function windowText(election: PublicElection) {
  return (
    <>
      از <b>{formatTehranDateTime(election.opensAt)}</b> تا <b>{formatTehranDateTime(election.closesAt)}</b>
    </>
  );
}

const CHANNEL_TEXT = {
  IN_PERSON: "به‌صورت حضوری در دفتر مجتمع",
  PROXY: "به‌صورت وکالتی در دفتر مجتمع",
} as const;

/** The voting page (ELEC-07): one screen per state, read on the server from
 *  the voting cookie. Mobile first, 375px wide and up. */
export default function VoterApp({
  state,
  officePhone,
}: {
  state: VoterPageState;
  officePhone: string | null;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState<string | null>(null);
  const title = "election" in state ? state.election.title : null;

  /** A refused action because the session or the link ended: read the page
   *  again, which then shows why. */
  const onSessionLost = (message: string) => {
    if (
      message === errorMSG.votingSessionExpired ||
      message === errorMSG.votingLinkInvalid ||
      message === errorMSG.electionNotAcceptingVotes ||
      message === errorMSG.alreadyVoted ||
      message === errorMSG.identityRequired
    ) {
      setNotice(message);
      router.refresh();
    }
  };

  let body: React.ReactNode;
  switch (state.kind) {
    case "invalid":
      body = (
        <Message icon={<Link2Off className="h-7 w-7" />} tone="red" title="این لینک معتبر نیست">
          <p className="text-sm leading-7 text-muted-foreground">
            شاید لینک تازه‌تری برایتان فرستاده شده باشد؛ آخرین پیام را ببینید. اگر مشکل ماند با دفتر
            مجتمع تماس بگیرید.
          </p>
          <ContactOffice phone={officePhone} />
        </Message>
      );
      break;
    case "expired":
      body = (
        <Message icon={<Clock className="h-7 w-7" />} title="زمان این صفحه تمام شده است">
          <p className="text-sm leading-7 text-muted-foreground">
            برای ادامه، لینک رأی‌گیری را دوباره از پیامی که برایتان فرستاده شده باز کنید. هر بار که
            لینک را باز می‌کنید، تا ۳۰ دقیقه فرصت دارید.
          </p>
        </Message>
      );
      break;
    case "cancelled":
      body = (
        <Message icon={<Ban className="h-7 w-7" />} title="این انتخابات لغو شده است">
          {state.reason && (
            <p className="text-sm leading-7 text-muted-foreground">دلیل: {state.reason}</p>
          )}
        </Message>
      );
      break;
    case "closed":
      body = (
        <Message icon={<CalendarX className="h-7 w-7" />} title="رأی‌گیری به پایان رسیده است">
          <p className="text-sm leading-7 text-muted-foreground">
            رأی‌گیری {formatTehranDateTime(state.election.closesAt)} بسته شد. نتایج پس از شمارش در
            پنل مالکان (بخش انتخابات) منتشر می‌شود.
          </p>
        </Message>
      );
      break;
    case "voted": {
      const { date, time } = tehranDateAndTime(state.votedAt);
      const office = state.channel === "IN_PERSON" || state.channel === "PROXY";
      body = (
        <Message icon={<Vote className="h-7 w-7" />} tone="green" title="رأی شما قبلاً ثبت شده است">
          <div className="w-full rounded-lg border bg-card p-4 text-start text-sm leading-7">
            رأی شما در تاریخ <b>{date}</b> ساعت <b>{time}</b>{" "}
            {office ? (
              <b>{CHANNEL_TEXT[state.channel as "IN_PERSON" | "PROXY"]}</b>
            ) : (
              <>
                {state.device && (
                  <>
                    از دستگاه <b dir="ltr">{state.device}</b>{" "}
                  </>
                )}
                {state.city && (
                  <>
                    در <b>{state.city}</b>{" "}
                  </>
                )}
              </>
            )}
            ثبت شده است.
          </div>
          <p className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-3 text-start text-sm text-red-800">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /> اگر شما رأی نداده‌اید، همین حالا با
            دفتر مجتمع تماس بگیرید.
          </p>
          <ContactOffice phone={officePhone} />
        </Message>
      );
      break;
    }
    case "annulled":
      body = (
        <Message icon={<Ban className="h-7 w-7" />} tone="red" title="رأی شما توسط بازرس باطل شده است">
          <div className="w-full rounded-lg border bg-card p-4 text-start text-sm leading-7">
            <p className="text-xs text-muted-foreground">دلیل</p>
            {state.reason ? `«${state.reason}»` : "—"}
            {(state.annulledAt || state.inspectorName) && (
              <p className="mt-2 text-xs text-muted-foreground">
                {state.annulledAt && formatTehranDateTime(state.annulledAt)}
                {state.inspectorName && ` · بازرس: ${state.inspectorName}`}
              </p>
            )}
          </div>
          <p className="text-sm leading-7 text-muted-foreground">
            این رأی شمرده نمی‌شود. اگر اعتراض دارید با دفتر مجتمع یا بازرس تماس بگیرید.
          </p>
          <ContactOffice phone={officePhone} />
        </Message>
      );
      break;
    case "notOpen":
      body = (
        <div className="space-y-4 p-4">
          <div className="rounded-lg border bg-accent p-4 text-center">
            <p className="text-sm text-muted-foreground">تا شروع رأی‌گیری</p>
            <Countdown until={state.election.opensAt} />
            <p className="mt-3 text-sm">{windowText(state.election)}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              همین لینک را نگه دارید؛ در زمان شروع با آن رأی می‌دهید.
            </p>
          </div>
          {state.election.description && (
            <p className="whitespace-pre-line text-sm leading-7">{state.election.description}</p>
          )}
          {state.races.map((race) => (
            <section key={race.id} className="space-y-2">
              <h2 className="font-semibold">
                {race.title}{" "}
                <span className="text-xs font-normal text-muted-foreground">
                  · {toPersianDigits(race.seats)} کرسی
                </span>
              </h2>
              {race.candidates
                .filter((c) => !c.withdrawn)
                .map((c) => (
                  <CandidateCard key={c.id} candidate={c} />
                ))}
            </section>
          ))}
        </div>
      );
      break;
    case "identity":
      body = (
        <>
          <IdentityStep
            voter={state.voter}
            onDone={() => router.refresh()}
            onSessionLost={onSessionLost}
          />
          <div className="px-5 pb-5">
            <PrivacyNote />
          </div>
        </>
      );
      break;
    case "ballot":
      body = (
        <BallotStep
          election={state.election}
          voter={state.voter}
          races={state.races}
          onSessionLost={onSessionLost}
        />
      );
      break;
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col border-x bg-background">
      <header className="flex items-center gap-2 border-b bg-background px-4 py-3">
        <span className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
          <Building2 className="h-4 w-4" />
        </span>
        <span className="grid leading-tight">
          <span className="text-sm font-semibold">مجتمع تجاری فردوسی</span>
          {title && <span className="text-xs text-muted-foreground">{title}</span>}
        </span>
      </header>
      {notice && (
        <p className="border-b bg-amber-50 px-4 py-2 text-xs text-amber-900" role="status">
          {notice}
        </p>
      )}
      <main className="flex-1">{body}</main>
    </div>
  );
}
