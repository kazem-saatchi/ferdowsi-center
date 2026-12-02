import { format } from "date-fns-jalali";
import { toPersianDigits } from "./formatNumber";
import { faIR } from "date-fns-jalali/locale";

export function formatPersianDate(date: Date): string {
  return format(date, "yyyy/MM/dd", { locale: faIR });
}

export function currentJalaliYear(): { toString: string; toNumber: number } {
  return {
    toString: format(new Date(), "yyyy", { locale: faIR }),
    toNumber: parseInt(format(new Date(), "yyyy", { locale: faIR })),
  };
}

/** The one date format for the UI: Jalali "۱۴۰۵/۰۷/۲۵" in Persian digits.
 *  (formatPersianDate above keeps Latin digits for the Excel exports.) */
export function formatJalaliDate(date: Date | string | number): string {
  return toPersianDigits(format(new Date(date), "yyyy/MM/dd"));
}

/** Jalali date and time, "۱۴۰۵/۰۸/۰۴ ۲۲:۳۵". */
export function formatJalaliDateTime(date: Date | string | number): string {
  return toPersianDigits(format(new Date(date), "yyyy/MM/dd HH:mm"));
}

const tehranJalaliYear = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", {
  timeZone: "Asia/Tehran",
  year: "numeric",
});

/** The Jalali year a stored date belongs to, read on the Tehran calendar.
 *  Charges are stored as UTC midnight of their Tehran date and manual entries
 *  carry a real time of day; read in Tehran both land on the right day, so a
 *  row on 1 Farvardin is never counted in the year before, whatever time zone
 *  the browser or server is in. */
export function jalaliYearOf(date: Date | string | number): number {
  const year = tehranJalaliYear
    .formatToParts(new Date(date))
    .find((part) => part.type === "year");
  return Number(year?.value);
}

/** Every Jalali year the dates fall in, newest first. */
export function jalaliYearsOf(dates: (Date | string | number)[]): number[] {
  return Array.from(new Set(dates.map(jalaliYearOf))).sort((a, b) => b - a);
}
