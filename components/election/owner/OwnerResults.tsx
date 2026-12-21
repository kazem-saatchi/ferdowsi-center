"use client";

import { useMemo, useState } from "react";
import { Check, Search, Users, X } from "lucide-react";
import type {
  OwnerElectionBase,
  OwnerParticipant,
  OwnerResults as Results,
} from "@/server/elections/ownerPortal";
import { Input } from "@/components/ui/input";
import RaceResultCard from "@/components/election/RaceResultCard";
import { WEIGHTING_HELP, WEIGHTING_LABEL } from "@/lib/election/labels";
import { plaqueList } from "@/lib/election/plaques";
import { formatWeight, percentText } from "@/lib/election/weight";
import { formatNumber, normalizeForSearch, toPersianDigits } from "@/utils/formatNumber";

/** Turnout against quorum, with the weighting named. Totals only: no split
 *  by channel, which together with the list of names could point at the
 *  few who voted by proxy or at the office. */
export function OwnerTurnout({
  election,
  results,
}: {
  election: OwnerElectionBase;
  results: Results;
}) {
  const { turnout, ballots } = results;
  const w = election.weighting;
  const weightShare = turnout.totalWeight > 0 ? turnout.votedWeight / turnout.totalWeight : 0;
  const voterShare = turnout.voters > 0 ? turnout.votedVoters / turnout.voters : 0;
  return (
    <section className="space-y-3 rounded-lg border bg-card p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">
          مشارکت{" "}
          <span className="ms-1 rounded-full bg-muted px-2 py-0.5 text-xs font-normal">
            وزن‌دهی: {WEIGHTING_LABEL[w]}
          </span>
        </p>
        {turnout.quorumMet ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
            <Check className="h-3.5 w-3.5" /> حد نصاب {toPersianDigits(turnout.quorumPercent)}٪
            حاصل شد
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-700">
            <X className="h-3.5 w-3.5" /> حد نصاب {toPersianDigits(turnout.quorumPercent)}٪ حاصل
            نشد
          </span>
        )}
      </div>
      <div>
        <div className="mb-1 flex justify-between gap-2">
          <span>وزن رأی‌های شمرده‌شده</span>
          <span>
            <b>{formatWeight(turnout.votedWeight, w)}</b> از {formatWeight(turnout.totalWeight, w)}{" "}
            · {percentText(weightShare)}
          </span>
        </div>
        <div className="relative h-3 rounded-full bg-muted">
          <div
            className="h-3 rounded-full bg-primary"
            style={{ width: `${Math.min(weightShare, 1) * 100}%` }}
          />
          <div
            className="absolute -top-1 h-5 border-s-2 border-dashed border-foreground"
            style={{ insetInlineStart: `${turnout.quorumPercent}%` }}
          />
        </div>
      </div>
      <p className="leading-7 text-muted-foreground">
        {formatNumber(turnout.votedVoters)} از {formatNumber(turnout.voters)} مالک رأی دادند (
        {percentText(voterShare)}). {WEIGHTING_HELP[w]}
      </p>
      <p className="text-xs text-muted-foreground">
        برگه‌ی تمام‌سفید: {toPersianDigits(ballots.allBlank)} · رأی باطل شده (شمرده نشد):{" "}
        {toPersianDigits(ballots.annulled)}
      </p>
    </section>
  );
}

export function OwnerRaceResults({
  election,
  results,
}: {
  election: OwnerElectionBase;
  results: Results;
}) {
  return (
    <div className="space-y-4">
      {results.races.map((race) => (
        <RaceResultCard
          key={race.raceId}
          race={race}
          weighting={election.weighting}
          totalBallots={results.ballots.counted}
        />
      ))}
    </div>
  );
}

const FIRST_ROWS = 30;

/** Who took part: name and plaques, by name. Annulled votes are marked; no
 *  choices, no times, no channel. */
export function OwnerParticipation({ people }: { people: OwnerParticipant[] }) {
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    const q = normalizeForSearch(query.trim());
    if (!q) return people;
    return people.filter(
      (p) =>
        normalizeForSearch(p.personName).includes(q) ||
        p.plaques.some((plaque) => String(plaque).includes(q))
    );
  }, [people, query]);
  const shown = all || query ? rows : rows.slice(0, FIRST_ROWS);

  return (
    <section className="space-y-3 rounded-lg border p-4">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Users className="h-5 w-5 text-primary" /> شرکت‌کنندگان
      </h2>
      <p className="text-sm leading-7 text-muted-foreground">
        نام و پلاک مالکانی که رأی دادند، بدون انتخاب‌ها و بدون زمان. رأی‌های باطل‌شده علامت
        خورده‌اند؛ دلیلشان در صورتجلسه است. اگر نامتان اینجاست ولی رأی نداده‌اید، با دفتر مجتمع
        تماس بگیرید.
      </p>
      <div className="relative sm:w-72">
        <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="نام یا پلاک"
          className="ps-9"
        />
      </div>
      <ul className="divide-y rounded-md border text-sm">
        {shown.map((p, i) => (
          <li key={`${p.personName}-${i}`} className="flex items-center justify-between gap-2 px-3 py-2">
            <span>
              {p.personName}
              {p.annulled && (
                <span className="ms-2 rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
                  رأی باطل شده
                </span>
              )}
            </span>
            <span className="text-xs text-muted-foreground">واحد {plaqueList(p.plaques)}</span>
          </li>
        ))}
        {shown.length === 0 && (
          <li className="px-3 py-4 text-center text-muted-foreground">کسی پیدا نشد.</li>
        )}
      </ul>
      {!query && rows.length > FIRST_ROWS && (
        <p className="text-xs text-muted-foreground">
          {toPersianDigits(shown.length)} از {toPersianDigits(rows.length)} نفر ·{" "}
          <button type="button" className="text-primary hover:underline" onClick={() => setAll((v) => !v)}>
            {all ? "نمایش کمتر" : "نمایش همه"}
          </button>
        </p>
      )}
    </section>
  );
}
