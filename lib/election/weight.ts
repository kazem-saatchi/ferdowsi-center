// How a vote weight reads in Persian: a count of units, or square metres in
// an area-weighted election. Shared by the admin pages and the owner portal.
// Client-safe (type-only Prisma import).

import type { VoteWeighting } from "@prisma/client";
import { formatNumber, toPersianDigits } from "@/utils/formatNumber";

/** "۱۲"، "۳۷٫۴ متر" */
export function formatWeight(value: number, weighting: VoteWeighting): string {
  const rounded = Math.round(value * 10) / 10;
  const [whole, fraction] = rounded.toString().split(".");
  const text = formatNumber(Number(whole)) + (fraction ? `٫${toPersianDigits(fraction)}` : "");
  return weighting === "BY_AREA" ? `${text} متر` : text;
}

/** A share as a percentage with one decimal: "۴۲٫۵٪". */
export function percentText(share: number): string {
  return `${toPersianDigits((share * 100).toFixed(1))}٪`;
}
