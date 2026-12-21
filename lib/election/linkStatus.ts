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

/** Whether the voter has a vote that counts now: voted, and not annulled, or
 *  voted again on a new link after an annulment that allowed it (the
 *  annulment clears votedAt then). The rule of the count (results.ts), for
 *  the voter record and the inspector's list. */
export function voteCounts(
  voter: Pick<LinkStatusFields, "votedAt" | "annulledAt" | "revoteAllowed">
): boolean {
  return voter.votedAt !== null && (voter.annulledAt === null || voter.revoteAllowed);
}

/** Whether the voter has a vote that counts, or an annulled one with no
 *  second chance: either way a link would be of no use, so copy, WhatsApp,
 *  a new link and the export all skip them. */
export function hasVoted(voter: Pick<LinkStatusFields, "votedAt" | "annulledAt" | "revoteAllowed">): boolean {
  if (voter.annulledAt) return !voter.revoteAllowed;
  return voter.votedAt !== null;
}

/** Annulled, then voted, then opened, then sent. "Sent" means an admin copied
 *  the message or opened WhatsApp with it since the last new link; an sms.ir
 *  export alone does not count, because nobody knows whether the file was
 *  ever uploaded. */
export function linkStatus(voter: LinkStatusFields): LinkStatus {
  if (voter.annulledAt) return "ANNULLED";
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
