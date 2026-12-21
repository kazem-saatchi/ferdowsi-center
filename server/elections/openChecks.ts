// What stands in the way of opening an election (ELEC-04). Pure, so the
// Voters tab shows exactly the checks `openElection` runs inside its
// transaction.

import { errorMSG } from "@/utils/messages";
import { toPersianDigits } from "@/utils/formatNumber";

export interface OpenCheckInput {
  races: { title: string; seats: number; candidates: number }[];
  closesAt: Date;
  inspectors: { personName: string; hasKey: boolean }[];
  voters: number;
  now: Date;
}

export interface OpenChecks {
  /** Each one refuses the opening. */
  blocking: string[];
  /** Shown before opening, never refuse it. */
  warnings: string[];
}

export function openChecks(input: OpenCheckInput): OpenChecks {
  const blocking: string[] = [];
  const warnings: string[] = [];

  if (input.races.length === 0) blocking.push(errorMSG.electionNoRaces);
  if (input.closesAt.getTime() <= input.now.getTime()) {
    blocking.push(errorMSG.electionClosesInPast);
  }
  if (input.inspectors.length === 0) {
    blocking.push(errorMSG.electionHasNoInspectors);
  } else {
    const missing = input.inspectors.filter((i) => !i.hasKey).map((i) => i.personName);
    if (missing.length) {
      blocking.push(`${errorMSG.inspectorKeyMissing} (${missing.join("، ")})`);
    }
  }
  if (input.voters === 0) blocking.push(errorMSG.electionNoVoters);

  for (const race of input.races) {
    if (race.candidates < race.seats) {
      warnings.push(
        `بخش «${race.title}» ${toPersianDigits(race.candidates)} نامزد برای ${toPersianDigits(race.seats)} کرسی دارد.`
      );
    }
  }
  return { blocking, warnings };
}
