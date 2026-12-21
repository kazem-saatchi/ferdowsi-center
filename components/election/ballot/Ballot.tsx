"use client";

// The ballot (برگه‌ی رأی), shared by the owner's voting page (ELEC-07) and
// the office device for in-person and proxy votes (ELEC-08). Only what is on
// screen: the server checks every rule again when the ballot is cast.

import { Ban } from "lucide-react";
import type { BallotRace } from "@/server/elections/voterPage";
import type { BallotChoicesData } from "@/schema/electionSchema";
import CandidateCard from "@/components/election/CandidateCard";
import { toPersianDigits } from "@/utils/formatNumber";
import { cn } from "@/lib/utils";

/** Per race: the chosen candidates, or a blank vote. */
export type BallotSelection = Record<string, { blank: boolean; ids: string[] }>;

export function emptySelection(races: BallotRace[]): BallotSelection {
  return Object.fromEntries(races.map((race) => [race.id, { blank: false, ids: [] }]));
}

/** Races with neither a choice nor «رأی سفید». */
export function missingRaces(races: BallotRace[], selection: BallotSelection): BallotRace[] {
  return races.filter((race) => {
    const answer = selection[race.id];
    return !answer || (!answer.blank && answer.ids.length === 0);
  });
}

/** What the cast actions take. */
export function toBallotChoices(
  races: BallotRace[],
  selection: BallotSelection
): BallotChoicesData {
  return {
    races: races.map((race) => {
      const answer = selection[race.id] ?? { blank: false, ids: [] };
      return {
        raceId: race.id,
        blank: answer.blank,
        candidateIds: answer.blank ? [] : answer.ids,
      };
    }),
  };
}

export function missingMessage(missing: BallotRace[]): string {
  return `برای «${missing.map((r) => r.title).join("» و «")}» کسی را انتخاب کنید یا «رأی سفید» را بزنید.`;
}

function RaceSection({
  race,
  answer,
  onChange,
}: {
  race: BallotRace;
  answer: { blank: boolean; ids: string[] };
  onChange: (answer: { blank: boolean; ids: string[] }) => void;
}) {
  const full = answer.ids.length >= race.maxChoices;
  const toggle = (id: string, checked: boolean) => {
    if (checked) {
      if (full || answer.ids.includes(id)) return;
      onChange({ blank: false, ids: [...answer.ids, id] });
    } else {
      onChange({ blank: false, ids: answer.ids.filter((x) => x !== id) });
    }
  };

  return (
    <section className="space-y-2" aria-labelledby={`race-${race.id}`}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 id={`race-${race.id}`} className="font-semibold">
          {race.title}
        </h2>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-xs font-medium",
            full ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
          )}
          aria-live="polite"
        >
          {toPersianDigits(answer.ids.length)} از {toPersianDigits(race.maxChoices)}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        حداکثر {toPersianDigits(race.maxChoices)} نفر را انتخاب کنید.
        {full && " به حداکثر رسیده‌اید؛ برای تغییر، یکی را بردارید."}
      </p>
      <div className="space-y-2">
        {race.candidates.map((candidate) => (
          <CandidateCard
            key={candidate.id}
            candidate={candidate}
            mode="ballot"
            checked={answer.ids.includes(candidate.id)}
            disabled={full}
            onCheckedChange={(checked) => toggle(candidate.id, checked)}
          />
        ))}
        <button
          type="button"
          role="checkbox"
          aria-checked={answer.blank}
          onClick={() => onChange(answer.blank ? { blank: false, ids: [] } : { blank: true, ids: [] })}
          className={cn(
            "flex w-full items-center gap-3 rounded-lg border border-dashed p-3 text-start text-sm",
            answer.blank && "border-primary bg-accent ring-1 ring-primary"
          )}
        >
          <Ban className="h-5 w-5 shrink-0 text-muted-foreground" />
          <span>
            <b>رأی سفید</b>
            <span className="block text-xs text-muted-foreground">
              در این بخش به هیچ‌کس رأی نمی‌دهم.
            </span>
          </span>
        </button>
      </div>
    </section>
  );
}

export function BallotForm({
  races,
  selection,
  onChange,
  className,
}: {
  races: BallotRace[];
  selection: BallotSelection;
  onChange: (selection: BallotSelection) => void;
  className?: string;
}) {
  return (
    <div className={cn("space-y-6", className)}>
      {races.map((race) => (
        <RaceSection
          key={race.id}
          race={race}
          answer={selection[race.id] ?? { blank: false, ids: [] }}
          onChange={(answer) => onChange({ ...selection, [race.id]: answer })}
        />
      ))}
    </div>
  );
}

/** The review before «ثبت نهایی». */
export function BallotSummary({
  races,
  selection,
}: {
  races: BallotRace[];
  selection: BallotSelection;
}) {
  return (
    <div className="space-y-3">
      {races.map((race) => {
        const answer = selection[race.id] ?? { blank: false, ids: [] };
        const chosen = race.candidates.filter((c) => answer.ids.includes(c.id));
        return (
          <div key={race.id} className="rounded-lg border p-3">
            <p className="text-sm font-semibold">{race.title}</p>
            {answer.blank ? (
              <p className="mt-1 text-sm text-muted-foreground">رأی سفید</p>
            ) : (
              <ul className="mt-1 list-inside list-disc text-sm">
                {chosen.map((c) => (
                  <li key={c.id}>{c.personName}</li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}
