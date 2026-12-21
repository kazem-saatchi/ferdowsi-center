// Where each voter's link stands, derived from the voter row (ELEC-05). Shared
// by the Send links tab, its filters, the sms.ir export and, later, the
// inspector's voter list. Type-only Prisma imports: client-safe.

export type LinkStatus = "NOT_SENT" | "SENT" | "OPENED" | "VOTED" | "ANNULLED";

export interface LinkStatusFields {
  lastSentAt: Date | null;
  firstOpenedAt: Date | null;
  votedAt: Date | null;
  annulledAt: Date | null;
  revoteAllowed: boolean;
}

type VoteFields = Pick<LinkStatusFields, "votedAt" | "annulledAt" | "revoteAllowed">;

// How an annulment shows on the voter row (ELEC-14):
// - without a revote: annulledAt set, votedAt kept; the vote is off the
//   count for good;
// - with a revote: annulledAt set, revoteAllowed, and votedAt cleared (the
//   old vote moved to the log) with a new link;
// - once the owner votes again on that link, the cast clears the annulment
//   from the row and keeps it in the new vote's BALLOT_CAST log row
//   (EARLIER_ANNULMENT_KEY): the row is a plain vote that counts, and can be
//   annulled again like any other.

/** Where the cast keeps an annulment whose revote was used: the meta of the
 *  new vote's BALLOT_CAST row. */
export const EARLIER_ANNULMENT_KEY = "earlierAnnulment";

/** What the cast moves off the voter row; annulledBy is the inspector id. */
export interface EarlierAnnulmentMeta {
  annulledAt: string | null;
  annulledBy: string | null;
  annulReason: string | null;
}

export interface EarlierAnnulment {
  annulledAt: Date | null;
  annulledBy: string | null;
  annulReason: string | null;
}

/** The earlier annulment a BALLOT_CAST row's meta carries, if any. */
export function earlierAnnulmentOf(meta: unknown): EarlierAnnulment | null {
  if (!meta || typeof meta !== "object" || Array.isArray(meta)) return null;
  const value = (meta as Record<string, unknown>)[EARLIER_ANNULMENT_KEY];
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const text = (x: unknown) => (typeof x === "string" && x ? x : null);
  const at = text(v.annulledAt);
  const date = at ? new Date(at) : null;
  return {
    annulledAt: date && !Number.isNaN(date.getTime()) ? date : null,
    annulledBy: text(v.annulledBy),
    annulReason: text(v.annulReason),
  };
}

/** Whether the voter has a vote that counts now: voted, and not annulled.
 *  (A row annulled with a revote has votedAt cleared until the owner votes
 *  again, and that vote clears the annulment; the revoteAllowed branch only
 *  keeps a row of the earlier shape, annulled and voted again, counted.) The
 *  one rule for turnout, the Voters tab and the inspector's list. */
export function voteCounts(voter: VoteFields): boolean {
  return voter.votedAt !== null && (voter.annulledAt === null || voter.revoteAllowed);
}

/** Whether the voter has a vote that counts, or an annulled one with no
 *  second chance: either way a link would be of no use, so copy, WhatsApp,
 *  a new link and the export all skip them. */
export function hasVoted(voter: VoteFields): boolean {
  if (voter.annulledAt && !voter.revoteAllowed) return true;
  return voter.votedAt !== null;
}

/** Annulled, then voted, then opened, then sent. "Sent" means an admin copied
 *  the message or opened WhatsApp with it since the last new link; an sms.ir
 *  export alone does not count, because nobody knows whether the file was
 *  ever uploaded. A vote annulled with a revote allowed shows where the new
 *  link stands: "not sent" until an admin sends it. */
export function linkStatus(voter: LinkStatusFields): LinkStatus {
  if (voter.annulledAt && !voter.revoteAllowed) return "ANNULLED";
  if (voter.votedAt) return "VOTED";
  if (voter.firstOpenedAt) return "OPENED";
  if (voter.lastSentAt) return "SENT";
  return "NOT_SENT";
}

export const LINK_STATUS_LABEL: Record<LinkStatus, string> = {
  NOT_SENT: "ارسال نشده",
  SENT: "ارسال شده",
  OPENED: "باز شده",
  VOTED: "رأی داده",
  ANNULLED: "رأی باطل شده",
};

export const LINK_STATUS_CLASS: Record<LinkStatus, string> = {
  NOT_SENT: "bg-muted text-foreground",
  SENT: "bg-sky-100 text-sky-800",
  OPENED: "bg-amber-100 text-amber-800",
  VOTED: "bg-emerald-100 text-emerald-800",
  ANNULLED: "bg-red-100 text-red-700",
};

/** The Send links tab's filters, each one status. */
export const LINK_FILTERS = [
  { key: "ALL", label: "همه" },
  { key: "NOT_SENT", label: "ارسال نشده" },
  { key: "SENT", label: "ارسال شده، باز نشده" },
  { key: "OPENED", label: "باز شده، رأی نداده" },
  { key: "VOTED", label: "رأی داده" },
] as const;

export type LinkFilter = (typeof LINK_FILTERS)[number]["key"];

/** Who goes into the sms.ir file (ELEC-06). */
export const SMS_EXPORT_FILTERS = ["ALL", "NOT_SENT", "NOT_VOTED"] as const;
export type SmsExportFilter = (typeof SMS_EXPORT_FILTERS)[number];

export const SMS_EXPORT_FILTER_LABEL: Record<SmsExportFilter, string> = {
  ALL: "همه‌ی رأی‌دهندگان",
  NOT_SENT: "فقط ارسال‌نشده‌ها",
  NOT_VOTED: "فقط کسانی که رأی نداده‌اند ـ یادآوری",
};

/** Whether a voter belongs in the export for `filter`: everyone, those whose
 *  link nobody has sent yet, or those who still have a vote to cast. */
export function inSmsExport(voter: LinkStatusFields, filter: SmsExportFilter): boolean {
  if (filter === "ALL") return true;
  if (filter === "NOT_SENT") return linkStatus(voter) === "NOT_SENT";
  return !hasVoted(voter);
}
