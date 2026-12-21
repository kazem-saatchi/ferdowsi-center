"use client";

import { useState } from "react";
import { CircleCheck, Copy, TriangleAlert } from "lucide-react";
import type { BallotRace, PublicElection, PublicVoter } from "@/server/elections/voterPage";
import { Button } from "@/components/ui/button";
import {
  BallotForm,
  BallotSelection,
  BallotSummary,
  emptySelection,
  missingMessage,
  missingRaces,
  toBallotChoices,
} from "@/components/election/ballot/Ballot";
import { formatReceiptCode } from "@/lib/election/receipt";
import { plaqueList } from "@/lib/election/plaques";
import { formatTehranDateTime } from "@/utils/localeDate";
import { toPersianDigits } from "@/utils/formatNumber";
import castBallot from "@/app/api/actions/election/castBallot";
import { browserInfo } from "./browserInfo";
import { PrivacyNote } from "./PrivacyNote";

function weightText(voter: PublicVoter): string {
  return voter.weighting === "BY_AREA"
    ? `${toPersianDigits(voter.weight)} متر مربع`
    : `${toPersianDigits(voter.weight)} رأی`;
}

/** ELEC-07 steps 4–7: the ballot, the review, the cast and the receipt. */
export default function BallotStep({
  election,
  voter,
  races,
  onSessionLost,
}: {
  election: PublicElection;
  voter: PublicVoter;
  races: BallotRace[];
  onSessionLost: (message: string) => void;
}) {
  const [stage, setStage] = useState<"ballot" | "confirm" | "receipt">("ballot");
  const [selection, setSelection] = useState<BallotSelection>(() => emptySelection(races));
  const [missing, setMissing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [receipt, setReceipt] = useState<{ code: string; at: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const top = () => window.scrollTo({ top: 0 });

  const review = () => {
    const left = missingRaces(races, selection);
    if (left.length) {
      setMissing(missingMessage(left));
      return;
    }
    setMissing(null);
    setStage("confirm");
    top();
  };

  const cast = async () => {
    if (sending) return;
    setSending(true);
    setError(null);
    try {
      const response = await castBallot({
        ...toBallotChoices(races, selection),
        browser: browserInfo(),
      });
      if (response.success && response.data) {
        setReceipt({ code: response.data.receiptCode, at: new Date().toISOString() });
        // The choices are not kept on the page after the cast.
        setSelection(emptySelection(races));
        setStage("receipt");
        top();
      } else {
        setError(response.message);
        onSessionLost(response.message);
      }
    } catch {
      setError(
        "ارتباط با سرور برقرار نشد. دوباره امتحان کنید؛ اگر رأی ثبت شده باشد، با باز کردن دوباره‌ی لینک این را می‌بینید."
      );
    } finally {
      setSending(false);
    }
  };

  const copy = async () => {
    if (!receipt) return;
    try {
      await navigator.clipboard.writeText(formatReceiptCode(receipt.code));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const units = `${voter.plaques.length > 1 ? "واحدهای" : "واحد"} ${plaqueList(voter.plaques)}`;

  if (stage === "receipt" && receipt) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
          <CircleCheck className="h-9 w-9" />
        </span>
        <h1 className="text-xl font-semibold">رأی شما ثبت شد</h1>
        <p className="text-sm text-muted-foreground">
          {formatTehranDateTime(receipt.at)} · {weightText(voter)} ({units})
        </p>
        <div className="mt-2 w-full rounded-lg border-2 border-dashed border-primary bg-accent p-4">
          <p className="text-xs text-muted-foreground">کد رهگیری</p>
          <p className="my-1 font-mono text-3xl font-bold tracking-widest" dir="ltr">
            {formatReceiptCode(receipt.code)}
          </p>
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary"
          >
            <Copy className="h-3.5 w-3.5" /> {copied ? "کپی شد" : "کپی کد"}
          </button>
        </div>
        <p className="text-sm leading-7 text-muted-foreground">
          این کد را نگه دارید (یک اسکرین‌شات کافی است). پس از انتشار نتایج، با جست‌وجوی این کد در
          پنل مالکان می‌بینید که رأی شما شمرده شده است. جست‌وجو فقط شمرده‌شدن رأی را نشان می‌دهد، نه
          انتخاب‌های شما را.
        </p>
        <p className="text-xs text-muted-foreground">نام شما کنار این کد ذخیره نمی‌شود.</p>
      </div>
    );
  }

  if (stage === "confirm") {
    return (
      <div className="flex min-h-full flex-col">
        <div className="flex-1 space-y-3 p-4">
          <h1 className="text-lg font-semibold">بازبینی رأی</h1>
          <BallotSummary races={races} selection={selection} />
          <p className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /> پس از ثبت قابل تغییر نیست.
          </p>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <PrivacyNote />
        </div>
        <div className="sticky bottom-0 grid grid-cols-[1fr_2fr] gap-2 border-t bg-background/95 p-3">
          <Button
            variant="outline"
            className="h-11"
            disabled={sending}
            onClick={() => {
              setStage("ballot");
              setError(null);
            }}
          >
            ویرایش
          </Button>
          <Button className="h-11" disabled={sending} onClick={cast}>
            {sending ? "در حال ثبت…" : "ثبت نهایی"}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-col">
      <div className="space-y-1 border-b bg-card px-4 py-3 text-sm">
        <p>
          <b>{voter.personName}</b> · {units}
        </p>
        <p className="text-xs text-muted-foreground">
          مهلت: {formatTehranDateTime(election.closesAt)} · روی «بیشتر» بزنید تا سوابق و برنامه‌ها را
          ببینید.
        </p>
      </div>
      <BallotForm
        className="flex-1 p-4"
        races={races}
        selection={selection}
        onChange={(next) => {
          setSelection(next);
          setMissing(null);
        }}
      />
      <div className="px-4 pb-2">
        <PrivacyNote />
      </div>
      <div className="sticky bottom-0 space-y-2 border-t bg-background/95 p-3">
        {missing && (
          <p className="rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900" role="alert">
            {missing}
          </p>
        )}
        <Button className="h-11 w-full" onClick={review}>
          بازبینی و ثبت
        </Button>
      </div>
    </div>
  );
}
