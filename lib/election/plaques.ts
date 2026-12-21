// How a voter's plaques read in Persian, on the pages and in the link message
// the server writes. No imports from the server: client-safe.

import { toPersianDigits } from "@/utils/formatNumber";

/** "۲۱۲"، "۲۱۲ و ۲۱۴"، "۲۱۲، ۲۱۳ و ۲۱۴" */
export function plaqueList(plaques: number[]): string {
  const fa = plaques.map((p) => toPersianDigits(p));
  if (fa.length <= 1) return fa.join("");
  return `${fa.slice(0, -1).join("، ")} و ${fa[fa.length - 1]}`;
}
