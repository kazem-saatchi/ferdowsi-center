// Sending the voting links by hand (ELEC-05) and the sms.ir file (ELEC-06).
//
// A link exists in plain text only as the result of one of these calls: the
// pages never get it otherwise, and every call that reveals one is logged with
// the admin's name (copy, WhatsApp, export). A new link (reissue) ends the old
// one at once: its hash no longer matches, and tokenVersion + 1 ends any
// voting cookie the old link opened.

import { db } from "@/lib/db";
import { Election, ElectionVoter } from "@prisma/client";
import {
  ReissueLinkData,
  reissueLinkSchema,
  SmsExportData,
  smsExportSchema,
  VoterIdData,
  voterIdSchema,
} from "@/schema/electionSchema";
import { SafePerson } from "@/schema/personSchema";
import { parseOrThrow } from "@/server/validation";
import { internationalMobile, normalizeMobile } from "@/server/persons/phone";
import {
  DEFAULT_MESSAGE_TEMPLATE,
  linkMessage,
  smsParts,
  votingLink,
} from "@/lib/election/template";
import { hasVoted, inSmsExport, SmsExportFilter } from "@/lib/election/linkStatus";
import { errorMSG, successMSG } from "@/utils/messages";
import { logAdminEvent } from "./audit";
import { findElectionOrThrow } from "./elections";
import { decryptToken, encryptToken, hashToken, newToken } from "./tokens";

type Actor = Pick<SafePerson, "id" | "firstName" | "lastName">;

export const SITE_URL_ENV = "NEXT_PUBLIC_SITE_URL";

/** The site's address for the links, e.g. `https://ferdowsi-center.ir`,
 *  without a trailing slash. Read on every call, never guessed from the
 *  request or VERCEL_URL: a preview deployment's address in a link sent to
 *  owners would be wrong for good. */
export function siteUrl(): string {
  const raw = process.env[SITE_URL_ENV]?.trim();
  if (!raw) throw new Error(errorMSG.siteUrlMissing);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(errorMSG.siteUrlMissing);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error(errorMSG.siteUrlMissing);
  }
  return url.origin + url.pathname.replace(/\/+$/, "");
}

/** The voter's full message, with their real link in it. */
function messageFor(
  voter: Pick<ElectionVoter, "personName" | "plaques" | "tokenCipher">,
  election: Pick<Election, "closesAt">,
  template: string,
  base: string
): string {
  return linkMessage(template, voter, votingLink(base, decryptToken(voter.tokenCipher)), election.closesAt);
}

async function findVoterOrThrow(voterId: string) {
  const voter = await db.electionVoter.findUnique({
    where: { id: voterId },
    include: { election: true },
  });
  if (!voter) throw new Error(errorMSG.voterNotFound);
  return voter;
}

/** Links go out, or change, only while the election is OPEN. */
function assertOpen(election: Pick<Election, "status">): void {
  if (election.status !== "OPEN") throw new Error(errorMSG.linksOnlyOpen);
}

//------------------------------------------------------------------------------
// Copy and WhatsApp

export type RevealChannel = "COPY" | "WHATSAPP";

export interface RevealedLink {
  /** The whole message, for the clipboard. */
  text: string;
  /** For WhatsApp: `https://wa.me/98…?text=…`. */
  url?: string;
  message: string;
}

/** Builds one voter's message with their link, marks it sent and logs who
 *  revealed it. The counters move only if the link is still the one that was
 *  read: a reissue in between refuses, rather than hand out a dead link. */
export async function revealLink(
  data: VoterIdData,
  channel: RevealChannel,
  actor: Actor,
  now: Date = new Date()
): Promise<RevealedLink> {
  const input = parseOrThrow(voterIdSchema, data);
  const voter = await findVoterOrThrow(input.voterId);
  assertOpen(voter.election);
  if (hasVoted(voter)) throw new Error(errorMSG.voterAlreadyVoted);

  const whatsapp = channel === "WHATSAPP" ? internationalMobile(voter.phone) : null;
  if (channel === "WHATSAPP" && !whatsapp) throw new Error(errorMSG.voterNoMobile);

  const text = messageFor(
    voter,
    voter.election,
    voter.election.messageTemplate || DEFAULT_MESSAGE_TEMPLATE,
    siteUrl()
  );

  await db.$transaction(async (tx) => {
    const { count } = await tx.electionVoter.updateMany({
      where: { id: voter.id, tokenVersion: voter.tokenVersion },
      data: {
        firstSentAt: voter.firstSentAt ?? now,
        lastSentAt: now,
        sendCount: { increment: 1 },
      },
    });
    if (count !== 1) throw new Error(errorMSG.linkChanged);
    await logAdminEvent(tx, {
      electionId: voter.electionId,
      voterId: voter.id,
      event: channel === "WHATSAPP" ? "LINK_WHATSAPP" : "LINK_COPIED",
      actor,
      meta: { personName: voter.personName, tokenVersion: voter.tokenVersion },
    });
  });

  return {
    text,
    url: whatsapp ? `https://wa.me/${whatsapp}?text=${encodeURIComponent(text)}` : undefined,
    message: channel === "WHATSAPP" ? successMSG.actionSucceeded : successMSG.linkCopied,
  };
}

//------------------------------------------------------------------------------
// New link (reissue)

/** A new token for one voter, ending the old link and any session it opened.
 *  Refused once the voter has voted. An optional new mobile replaces the
 *  one on the roll. The new link counts as not sent yet, so it shows under
 *  "not sent" until someone sends it; the old times stay in the log. */
export async function reissueLink(
  data: ReissueLinkData,
  actor: Actor
): Promise<{ message: string }> {
  const input = parseOrThrow(reissueLinkSchema, data);
  const voter = await findVoterOrThrow(input.voterId);
  assertOpen(voter.election);
  if (hasVoted(voter)) throw new Error(errorMSG.voterAlreadyVoted);

  let phone: string | undefined;
  if (input.newPhone) {
    const normalized = normalizeMobile(input.newPhone);
    if (!normalized) throw new Error(errorMSG.invalidNewMobile);
    phone = normalized;
  }

  const token = newToken();
  await db.$transaction(async (tx) => {
    const { count } = await tx.electionVoter.updateMany({
      // The version and the vote in the where clause: a second reissue or a
      // vote cast meanwhile refuses this one instead of overwriting it.
      where: { id: voter.id, tokenVersion: voter.tokenVersion, votedAt: voter.votedAt },
      data: {
        tokenHash: hashToken(token),
        tokenCipher: encryptToken(token),
        tokenVersion: { increment: 1 },
        lastSentAt: null,
        firstOpenedAt: null,
        ...(phone ? { phone } : {}),
      },
    });
    if (count !== 1) throw new Error(errorMSG.linkChanged);
    await logAdminEvent(tx, {
      electionId: voter.electionId,
      voterId: voter.id,
      event: "LINK_REISSUED",
      actor,
      meta: {
        personName: voter.personName,
        reason: input.reason,
        tokenVersion: voter.tokenVersion + 1,
        ...(phone ? { oldPhone: voter.phone, newPhone: phone } : {}),
        // Cleared on the row so the new link starts as "not sent"; kept here.
        lastSentAt: voter.lastSentAt?.toISOString() ?? null,
        firstOpenedAt: voter.firstOpenedAt?.toISOString() ?? null,
      },
    });
  });
  return { message: successMSG.linkReissued };
}

//------------------------------------------------------------------------------
// The sms.ir file (ELEC-06)

export interface SmsRow {
  /** 09XXXXXXXXX */
  mobile: string;
  message: string;
  name: string;
  plaques: number[];
}

export interface SmsExport {
  rows: SmsRow[];
  /** Voters the filter picked but who have no usable mobile. */
  skipped: number;
  longest: { name: string; chars: number; parts: number } | null;
  message: string;
}

type ExportVoter = Pick<
  ElectionVoter,
  | "personName"
  | "plaques"
  | "phone"
  | "tokenCipher"
  | "lastSentAt"
  | "firstOpenedAt"
  | "votedAt"
  | "annulledAt"
  | "revoteAllowed"
>;

/** The rows of the file, from the voters' current tokens (never new ones,
 *  so the SMS link and the WhatsApp link of an owner are the same link). */
export function smsExportRows(
  voters: ExportVoter[],
  filter: SmsExportFilter,
  template: string,
  election: Pick<Election, "closesAt">,
  base: string
): Omit<SmsExport, "message"> {
  const rows: SmsRow[] = [];
  let skipped = 0;
  let longest: SmsExport["longest"] = null;
  for (const voter of voters) {
    if (!inSmsExport(voter, filter)) continue;
    const mobile = normalizeMobile(voter.phone);
    if (!mobile) {
      skipped += 1;
      continue;
    }
    const message = messageFor(voter, election, template, base);
    rows.push({ mobile, message, name: voter.personName, plaques: voter.plaques });
    const size = smsParts(message);
    if (!longest || size.chars > longest.chars) {
      longest = { name: voter.personName, ...size };
    }
  }
  return { rows, skipped, longest };
}

/** Everyone the filter picks, with a usable mobile, and their message: the
 *  election's own link message, or the reminder typed in the dialog. Logs
 *  LINKS_EXPORTED with the filter and the count. Sent fields are left alone:
 *  making the file is not sending it. */
export async function exportSmsLinks(data: SmsExportData, actor: Actor): Promise<SmsExport> {
  const input = parseOrThrow(smsExportSchema, data);
  const election = await findElectionOrThrow(input.electionId);
  assertOpen(election);
  const base = siteUrl();

  const voters = await db.electionVoter.findMany({
    where: { electionId: election.id },
    select: {
      personName: true,
      plaques: true,
      phone: true,
      tokenCipher: true,
      lastSentAt: true,
      firstOpenedAt: true,
      votedAt: true,
      annulledAt: true,
      revoteAllowed: true,
    },
    orderBy: { personName: "asc" },
  });
  const template =
    input.reminderTemplate || election.messageTemplate || DEFAULT_MESSAGE_TEMPLATE;
  const result = smsExportRows(voters, input.filter, template, election, base);
  if (result.rows.length === 0) throw new Error(errorMSG.smsExportEmpty);

  await logAdminEvent(db, {
    electionId: election.id,
    event: "LINKS_EXPORTED",
    actor,
    meta: {
      filter: input.filter,
      count: result.rows.length,
      skipped: result.skipped,
      reminder: input.reminderTemplate !== null,
    },
  });
  return { ...result, message: successMSG.linksExported };
}
