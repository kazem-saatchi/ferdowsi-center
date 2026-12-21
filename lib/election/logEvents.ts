// The election log in words (ELEC-12): a Persian label and colour per event,
// and one line of details from a row's `meta`. The details are built on the
// server from named fields only, so nothing sealed (sealedPrevious, evidence)
// and no raw meta ever reaches the page. Client-safe.

import { toPersianDigits } from "@/utils/formatNumber";
import { formatTehranDateTime } from "@/utils/localeDate";
import { CHANNEL_LABEL } from "./labels";
import { earlierAnnulmentOf, SMS_EXPORT_FILTER_LABEL, SmsExportFilter } from "./linkStatus";

export const LOG_EVENT_LABEL: Record<string, string> = {
  ELECTION_CREATED: "ساخت انتخابات",
  ELECTION_UPDATED: "ویرایش تنظیمات",
  DESCRIPTION_CHANGED: "تغییر توضیح",
  CLOSE_EXTENDED: "تمدید پایان",
  ELECTION_CANCELLED: "لغو انتخابات",
  RACE_ADDED: "افزودن بخش",
  RACE_UPDATED: "ویرایش بخش",
  RACE_DELETED: "حذف بخش",
  INSPECTOR_ADDED: "افزودن بازرس",
  INSPECTOR_REMOVED: "حذف بازرس",
  INSPECTOR_KEY_SET: "ساخت کلید بازرس",
  CANDIDATE_ADDED: "افزودن نامزد",
  CANDIDATE_UPDATED: "ویرایش نامزد",
  CANDIDATE_DELETED: "حذف نامزد",
  CANDIDATE_WITHDRAWN: "انصراف نامزد",
  ELECTION_OPENED: "شروع انتخابات",
  ELECTION_CLOSED: "بستن و شمارش",
  RESULTS_PUBLISHED: "انتشار نتایج",
  LINK_COPIED: "کپی لینک",
  LINK_WHATSAPP: "واتس‌اپ",
  LINK_REISSUED: "لینک جدید",
  LINKS_EXPORTED: "خروجی پیامک",
  LINK_OPENED: "باز شدن لینک",
  IDENTITY_SUBMITTED: "ثبت مرحله‌ی هویت",
  BALLOT_CAST: "ثبت رأی",
  VOTER_REFERRED: "ارجاع به بازرس",
  VOTER_VIEWED: "مشاهده‌ی پرونده",
  REPORT_VIEWED: "مشاهده‌ی گزارش",
  EVIDENCE_OPENED: "باز کردن شواهد هویت",
  EVIDENCE_REVIEWED: "بررسی شواهد هویت",
  VOTE_ANNULLED: "ابطال رأی",
  VOTE_RESTORED: "لغو ابطال",
};

const LOG_EVENT_CLASS: Record<string, string> = {
  ELECTION_OPENED: "bg-primary text-primary-foreground",
  ELECTION_CLOSED: "bg-primary text-primary-foreground",
  RESULTS_PUBLISHED: "bg-primary text-primary-foreground",
  ELECTION_CANCELLED: "bg-red-600 text-white",
  LINK_COPIED: "bg-sky-100 text-sky-800",
  LINK_WHATSAPP: "bg-emerald-100 text-emerald-800",
  LINKS_EXPORTED: "bg-violet-100 text-violet-800",
  LINK_REISSUED: "bg-orange-100 text-orange-800",
  CLOSE_EXTENDED: "bg-orange-100 text-orange-800",
  BALLOT_CAST: "bg-emerald-600 text-white",
  INSPECTOR_ADDED: "bg-violet-100 text-violet-800",
  INSPECTOR_REMOVED: "bg-violet-100 text-violet-800",
  INSPECTOR_KEY_SET: "bg-violet-100 text-violet-800",
  EVIDENCE_OPENED: "bg-violet-100 text-violet-800",
  EVIDENCE_REVIEWED: "bg-violet-100 text-violet-800",
  VOTER_REFERRED: "bg-amber-100 text-amber-800",
  VOTE_ANNULLED: "bg-red-600 text-white",
  VOTE_RESTORED: "bg-emerald-100 text-emerald-800",
};

export function logEventLabel(event: string): string {
  return LOG_EVENT_LABEL[event] ?? event;
}

export function logEventClass(event: string): string {
  return LOG_EVENT_CLASS[event] ?? "bg-muted text-foreground";
}

type Meta = Record<string, unknown>;

const str = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const num = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const when = (value: unknown): string | null => {
  const text = str(value);
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : formatTehranDateTime(date);
};

const EVIDENCE_RESULT: Record<string, string> = {
  MATCH: "با کارت ملی مالک مطابقت دارد",
  MISMATCH: "مطابقت ندارد",
  UNAVAILABLE: "مالک در دسترس نبود",
};

/** One line about a log row, from the fields each event is known to carry.
 *  Fields are picked by name: an unknown field, and anything sealed, is
 *  never shown. */
export function describeLogMeta(event: string, raw: unknown): string {
  const meta: Meta = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Meta) : {};
  const parts: (string | null)[] = [];
  switch (event) {
    case "ELECTION_CREATED":
    case "RACE_ADDED":
    case "RACE_UPDATED":
    case "RACE_DELETED":
      parts.push(str(meta.title));
      break;
    case "ELECTION_OPENED": {
      const voters = num(meta.voters);
      const inspectors = Array.isArray(meta.inspectors) ? meta.inspectors.length : null;
      if (voters !== null) parts.push(`${toPersianDigits(voters)} رأی‌دهنده`);
      if (inspectors !== null) parts.push(`${toPersianDigits(inspectors)} بازرس`);
      break;
    }
    case "ELECTION_CLOSED": {
      const ballots = num(meta.ballots);
      if (ballots !== null) parts.push(`${toPersianDigits(ballots)} برگه، به ترتیب تصادفی بازنویسی شد`);
      break;
    }
    case "ELECTION_CANCELLED":
      parts.push(str(meta.reason) && `دلیل: ${str(meta.reason)}`);
      break;
    case "RESULTS_PUBLISHED": {
      const failed = num(meta.failedChecks);
      parts.push(
        meta.checksOk === false
          ? `با وجود ${toPersianDigits(failed ?? 0)} ناهمخوانی در بررسی شمارش`
          : meta.checksOk === true
            ? "بررسی‌های شمارش درست"
            : null
      );
      break;
    }
    case "CLOSE_EXTENDED": {
      const from = when(meta.from);
      const to = when(meta.to);
      if (from && to) parts.push(`${from} ← ${to}`);
      break;
    }
    case "INSPECTOR_ADDED":
    case "INSPECTOR_REMOVED":
    case "CANDIDATE_ADDED":
    case "CANDIDATE_UPDATED":
    case "CANDIDATE_DELETED":
      parts.push(str(meta.personName));
      break;
    case "CANDIDATE_WITHDRAWN":
      parts.push(str(meta.personName), str(meta.reason) && `دلیل: ${str(meta.reason)}`);
      break;
    case "INSPECTOR_KEY_SET":
      parts.push(meta.replaced === true ? "کلید قبلی جایگزین شد" : "در حساب خودش");
      break;
    case "LINK_COPIED":
    case "LINK_WHATSAPP": {
      const version = num(meta.tokenVersion);
      if (version !== null && version > 1) parts.push(`لینک نسخه‌ی ${toPersianDigits(version)}`);
      break;
    }
    case "LINK_REISSUED":
      parts.push(str(meta.reason), str(meta.newPhone) ? "شماره‌ی موبایل عوض شد" : null);
      break;
    case "LINKS_EXPORTED": {
      const filter = str(meta.filter) as SmsExportFilter | null;
      const count = num(meta.count);
      parts.push(
        filter && SMS_EXPORT_FILTER_LABEL[filter] ? SMS_EXPORT_FILTER_LABEL[filter] : null,
        count !== null ? `${toPersianDigits(count)} ردیف` : null,
        meta.reminder === true ? "یادآوری" : null
      );
      break;
    }
    case "IDENTITY_SUBMITTED":
      parts.push(
        meta.resubmitted === true
          ? "ثبت دوباره · ثبت قبلی، مهر و موم، در گزارش ماند"
          : "مقادیر مهر و موم شد"
      );
      break;
    case "BALLOT_CAST": {
      const channel = str(meta.channel);
      if (channel && channel in CHANNEL_LABEL) {
        parts.push(CHANNEL_LABEL[channel as keyof typeof CHANNEL_LABEL]);
      }
      parts.push(str(meta.proxyName) && `وکیل: ${str(meta.proxyName)}`);
      // A vote on the new link after an annulment with a revote.
      if (earlierAnnulmentOf(meta)) parts.push("رأی مجدد پس از ابطال");
      break;
    }
    case "VOTER_REFERRED":
      parts.push(str(meta.note));
      break;
    case "EVIDENCE_REVIEWED": {
      const result = str(meta.result);
      parts.push(result ? EVIDENCE_RESULT[result] ?? null : null, str(meta.note));
      break;
    }
    case "VOTE_ANNULLED": {
      const version = num(meta.tokenVersion);
      parts.push(
        str(meta.reason),
        meta.revoteAllowed === true ? "رأی مجدد مجاز" : meta.revoteAllowed === false ? "بدون رأی مجدد" : null,
        version !== null ? `لینک جدید (نسخه‌ی ${toPersianDigits(version)})` : null
      );
      break;
    }
    case "VOTE_RESTORED":
      parts.push(
        str(meta.annulReason) && `ابطال: ${str(meta.annulReason)}`,
        meta.linkCancelled === true ? "لینک جدید باطل شد" : null
      );
      break;
    case "EVIDENCE_OPENED": {
      const copies = num(meta.copies);
      parts.push(
        "با کلید خود بازرس، در مرورگر او",
        copies !== null && copies > 1 ? `${toPersianDigits(copies)} ثبت` : null
      );
      break;
    }
  }
  return parts.filter((part): part is string => !!part).join(" · ");
}
