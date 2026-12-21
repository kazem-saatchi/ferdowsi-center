// The suspicious-activity report (ELEC-12): patterns in the log that are
// worth a look, so cheating can be caught while voting is still open. Pure
// functions over log and voter rows; audit.ts reads them and logs the view.
//
// These are flags, not verdicts: the center's shared Wi-Fi, a family phone or
// a VPN make the same patterns. Nothing here touches a ballot.

/** What the report reads of a log row. Never the meta itself: it can hold
 *  sealed evidence. */
export interface ReportEvent {
  voterId: string | null;
  event: string;
  at: Date;
  ip: string | null;
  userAgent: string | null;
  country: string | null;
  city: string | null;
  /** The admin or inspector, from meta.actorName. */
  actorName: string | null;
  /** BALLOT_CAST: meta.channel. */
  channel: string | null;
  /** meta.device, the parsed device. */
  device: string | null;
  /** LINK_REISSUED: meta.reason. */
  reason: string | null;
}

export interface ReportVoter {
  id: string;
  personName: string;
  plaques: number[];
  votedAt: Date | null;
  annulledAt: Date | null;
}

export const SAME_DEVICE_WINDOW_MS = 10 * 60_000;
export const AFTER_COPY_WINDOW_MS = 5 * 60_000;
/** The events the report needs from the log. */
export const REPORT_EVENTS = [
  "BALLOT_CAST",
  "LINK_COPIED",
  "LINK_WHATSAPP",
  "IDENTITY_SUBMITTED",
  "LINK_REISSUED",
] as const;
/** An admin had the link in hand: copied it, or opened WhatsApp with it. */
const LINK_REVEALS = new Set(["LINK_COPIED", "LINK_WHATSAPP"]);

export interface SameDeviceFlag {
  ip: string;
  userAgent: string;
  device: string | null;
  from: Date;
  to: Date;
  ballots: number;
  voterIds: string[];
}

export interface AfterCopyFlag {
  voterId: string;
  copiedAt: Date;
  copiedBy: string | null;
  via: "LINK_COPIED" | "LINK_WHATSAPP";
  castAt: Date;
  /** Whole minutes between the copy and the ballot. */
  minutes: number;
}

export interface RepeatFlag {
  voterId: string;
  identityTimes: Date[];
  reissues: { at: Date; by: string | null; reason: string | null }[];
}

export interface AbroadFlag {
  voterId: string;
  country: string;
  city: string | null;
  at: Date;
}

export interface FlaggedVoter {
  id: string;
  personName: string;
  plaques: number[];
  voted: boolean;
  annulled: boolean;
}

export interface SuspiciousReport {
  sameDevice: SameDeviceFlag[];
  afterCopy: AfterCopyFlag[];
  repeated: RepeatFlag[];
  abroad: AbroadFlag[];
  /** Ballots from outside Iran by country, most first. */
  abroadByCountry: { country: string; ballots: number }[];
  /** Every voter named by a flag above. */
  voters: Record<string, FlaggedVoter>;
}

const byTime = (a: { at: Date }, b: { at: Date }) => a.at.getTime() - b.at.getTime();

/** Ballots cast through the owner's link. An office vote's row holds the
 *  office computer's IP and browser, the same for every office vote, so it
 *  says nothing about the voter and is left out. */
export function onlineBallots(events: ReportEvent[]): (ReportEvent & { voterId: string })[] {
  return events
    .filter(
      (e): e is ReportEvent & { voterId: string } =>
        e.event === "BALLOT_CAST" && !!e.voterId && e.channel === "ONLINE"
    )
    .sort(byTime);
}

/** Several ballots from the same IP **and** the same user agent, each within
 *  10 minutes of the one before (the center's shared Wi-Fi makes the IP
 *  alone weak). A run with ballots of two or more voters is one flag. */
export function flagSameDevice(
  events: ReportEvent[],
  windowMs = SAME_DEVICE_WINDOW_MS
): SameDeviceFlag[] {
  const groups = new Map<string, (ReportEvent & { voterId: string })[]>();
  for (const ballot of onlineBallots(events)) {
    if (!ballot.ip || !ballot.userAgent) continue;
    const key = `${ballot.ip}\n${ballot.userAgent}`;
    groups.set(key, [...(groups.get(key) ?? []), ballot]);
  }

  const flags: SameDeviceFlag[] = [];
  groups.forEach((ballots) => {
    let run = [ballots[0]];
    const close = () => {
      const voterIds = Array.from(new Set(run.map((b) => b.voterId)));
      if (voterIds.length >= 2) {
        flags.push({
          ip: run[0].ip!,
          userAgent: run[0].userAgent!,
          device: run.find((b) => b.device)?.device ?? null,
          from: run[0].at,
          to: run[run.length - 1].at,
          ballots: run.length,
          voterIds,
        });
      }
    };
    for (let i = 1; i < ballots.length; i++) {
      if (ballots[i].at.getTime() - run[run.length - 1].at.getTime() <= windowMs) {
        run.push(ballots[i]);
      } else {
        close();
        run = [ballots[i]];
      }
    }
    close();
  });
  return flags.sort((a, b) => a.from.getTime() - b.from.getTime());
}

/** A ballot through the link within 5 minutes after an admin copied that
 *  voter's link (or opened WhatsApp with it). Measured from the latest such
 *  copy before the ballot. */
export function flagAfterCopy(
  events: ReportEvent[],
  windowMs = AFTER_COPY_WINDOW_MS
): AfterCopyFlag[] {
  const reveals = events
    .filter((e) => LINK_REVEALS.has(e.event) && e.voterId)
    .sort(byTime);
  const flags: AfterCopyFlag[] = [];
  for (const ballot of onlineBallots(events)) {
    const cast = ballot.at.getTime();
    const copy = reveals
      .filter((r) => r.voterId === ballot.voterId && r.at.getTime() <= cast)
      .pop();
    if (!copy || cast - copy.at.getTime() > windowMs) continue;
    flags.push({
      voterId: ballot.voterId,
      copiedAt: copy.at,
      copiedBy: copy.actorName,
      via: copy.event as AfterCopyFlag["via"],
      castAt: ballot.at,
      minutes: Math.floor((cast - copy.at.getTime()) / 60_000),
    });
  }
  return flags;
}

/** Voters who sent the identity step more than once, or whose link was
 *  reissued. The earlier entries stay sealed in the log for an inspector to
 *  compare. */
export function flagRepeated(events: ReportEvent[]): RepeatFlag[] {
  const by = new Map<string, RepeatFlag>();
  const entry = (voterId: string) => {
    const found = by.get(voterId) ?? { voterId, identityTimes: [], reissues: [] };
    by.set(voterId, found);
    return found;
  };
  for (const e of [...events].sort(byTime)) {
    if (!e.voterId) continue;
    if (e.event === "IDENTITY_SUBMITTED") entry(e.voterId).identityTimes.push(e.at);
    if (e.event === "LINK_REISSUED") {
      entry(e.voterId).reissues.push({ at: e.at, by: e.actorName, reason: e.reason });
    }
  }
  return Array.from(by.values()).filter(
    (flag) => flag.identityTimes.length > 1 || flag.reissues.length > 0
  );
}

/** Ballots through the link from outside Iran (castCountry ≠ IR). For
 *  information only: many owners use a VPN. A ballot with no country (no
 *  Vercel header) is not counted. */
export function flagAbroad(events: ReportEvent[]): AbroadFlag[] {
  return onlineBallots(events)
    .filter((b) => b.country && b.country.toUpperCase() !== "IR")
    .map((b) => ({ voterId: b.voterId, country: b.country!.toUpperCase(), city: b.city, at: b.at }));
}

export function buildReport(events: ReportEvent[], voters: ReportVoter[]): SuspiciousReport {
  const sameDevice = flagSameDevice(events);
  const afterCopy = flagAfterCopy(events);
  const repeated = flagRepeated(events);
  const abroad = flagAbroad(events);

  const countries = new Map<string, number>();
  for (const flag of abroad) countries.set(flag.country, (countries.get(flag.country) ?? 0) + 1);

  const named = new Set<string>([
    ...sameDevice.flatMap((f) => f.voterIds),
    ...afterCopy.map((f) => f.voterId),
    ...repeated.map((f) => f.voterId),
    ...abroad.map((f) => f.voterId),
  ]);
  const flaggedVoters: Record<string, FlaggedVoter> = {};
  for (const voter of voters) {
    if (!named.has(voter.id)) continue;
    flaggedVoters[voter.id] = {
      id: voter.id,
      personName: voter.personName,
      plaques: voter.plaques,
      voted: voter.votedAt !== null,
      annulled: voter.annulledAt !== null,
    };
  }

  return {
    sameDevice,
    afterCopy,
    repeated,
    abroad,
    abroadByCountry: Array.from(countries, ([country, ballots]) => ({ country, ballots })).sort(
      (a, b) => b.ballots - a.ballots || a.country.localeCompare(b.country)
    ),
    voters: flaggedVoters,
  };
}
