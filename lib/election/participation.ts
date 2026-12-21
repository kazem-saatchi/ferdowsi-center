// The participation Excel (ELEC-11): one row per voter on the roll, with
// whether, how and when they voted, and any annulment. No choices: nothing
// here comes from a ballot. Client-safe (type-only imports).

import type { ParticipationVoter } from "@/server/elections/results";
import { formatTehranDateTimeLatin } from "@/utils/localeDate";
import { CHANNEL_LABEL } from "./labels";

export interface ParticipationRow {
  index: number;
  personName: string;
  plaques: string;
  weight: number;
  voted: string;
  channel: string;
  votedAt: string;
  annulled: string;
  annulReason: string;
}

export const PARTICIPATION_COLUMNS: {
  key: keyof ParticipationRow;
  header: string;
  width: number;
}[] = [
  { key: "index", header: "ردیف", width: 6 },
  { key: "personName", header: "رأی‌دهنده", width: 24 },
  { key: "plaques", header: "پلاک‌ها", width: 14 },
  { key: "weight", header: "وزن", width: 8 },
  { key: "voted", header: "رأی داد", width: 8 },
  { key: "channel", header: "روش", width: 9 },
  { key: "votedAt", header: "زمان رأی (تهران)", width: 17 },
  { key: "annulled", header: "باطل شده", width: 18 },
  { key: "annulReason", header: "دلیل ابطال", width: 30 },
];

export function participationRows(voters: ParticipationVoter[]): ParticipationRow[] {
  return [...voters]
    .sort((a, b) => a.personName.localeCompare(b.personName, "fa"))
    .map((voter, i) => ({
      index: i + 1,
      personName: voter.personName,
      plaques: voter.plaques.join(", "),
      weight: voter.weight,
      voted: voter.votedAt ? "بله" : "خیر",
      channel: voter.votedAt && voter.channel ? CHANNEL_LABEL[voter.channel] : "",
      votedAt: voter.votedAt ? formatTehranDateTimeLatin(voter.votedAt) : "",
      // A revote clears votedAt, so with a revote allowed votedAt is the new
      // vote's: "voted" and the time above are that vote, which counts.
      annulled: voter.annulledAt
        ? voter.revoteAllowed
          ? voter.votedAt
            ? "بله، دوباره رأی داد"
            : "بله، رأی مجدد مجاز"
          : "بله"
        : "",
      annulReason: voter.annulledAt ? voter.annulReason ?? "" : "",
    }));
}
