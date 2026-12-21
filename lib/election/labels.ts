// Persian names for the election enums, shared by the admin pages and,
// later, the voter and owner pages. Type-only Prisma imports: client-safe.

import type { ElectionStatus, VoteChannel, VoteWeighting } from "@prisma/client";

export const ELECTION_STATUS_LABEL: Record<ElectionStatus, string> = {
  DRAFT: "پیش‌نویس",
  OPEN: "در جریان",
  CLOSED: "بسته ـ منتشر نشده",
  PUBLISHED: "منتشر شده",
  CANCELLED: "لغو شده",
};

export const ELECTION_STATUS_CLASS: Record<ElectionStatus, string> = {
  DRAFT: "bg-muted text-foreground",
  OPEN: "bg-emerald-100 text-emerald-800",
  CLOSED: "bg-amber-100 text-amber-800",
  PUBLISHED: "bg-primary text-primary-foreground",
  CANCELLED: "bg-red-100 text-red-700",
};

export const WEIGHTING_LABEL: Record<VoteWeighting, string> = {
  PER_UNIT: "هر واحد یک رأی",
  BY_AREA: "بر اساس متراژ",
};

export const WEIGHTING_HELP: Record<VoteWeighting, string> = {
  PER_UNIT:
    "وزن هر مالک = تعداد واحدهای تجاری و اداری او. مالک سه مغازه یک لینک و وزن ۳ دارد.",
  BY_AREA:
    "وزن هر مالک = مجموع متراژ واحدهای تجاری و اداری او (مترمربع). مالک ۱۲۰ متر وزنی چهار برابر مالک ۳۰ متر دارد.",
};

export const CHANNEL_LABEL: Record<VoteChannel, string> = {
  ONLINE: "آنلاین",
  IN_PERSON: "حضوری",
  PROXY: "وکالتی",
};

/** Lengths the candidate texts are held to, on the form and on the server. */
export const CANDIDATE_BIO_MAX = 500;
export const CANDIDATE_STATEMENT_MAX = 800;
